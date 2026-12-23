"""MediaMTX steuern: Konfiguration aus den Kameras erzeugen, Prozess starten/überwachen, Status abfragen.

MediaMTX holt die RTSP-Streams der Kameras und gibt sie ohne Umkodieren als WebRTC (LAN, < 0,1 s zusätzlich)
und Low-Latency-HLS (über den Tunnel, ca. 1–1,7 s statt 3–5 s mit normalem HLS – gemessen) an den Browser weiter. Der Monitor veröffentlicht sein Display per WHIP auf 'monitor'.
Die HTTP-Schnittstellen hören nur auf 127.0.0.1; der Browser erreicht sie über den Hub (/media/...).
Die Konfiguration wird als JSON geschrieben (gültiges YAML); MediaMTX lädt sie bei Änderungen selbst neu.
"""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import time
from pathlib import Path
from typing import Any

import httpx

from .cameras import Camera
from .names import NameCache
from .settings import Settings
from .talkback import VOG_PATH, path_config
from .usbcam import pick_encoder, usb_source_cmd

MONITOR_PATH = "monitor"


def record_path(c: Camera) -> str:
    """MediaMTX-Pfad, aus dem aufgenommen wird: eigener Pfad für den Hauptstream, sonst der Live-Pfad."""
    if c.kind != "test" and c.rtsp_record and c.rtsp_record != c.rtsp_live:
        return f"{c.id}_hq"
    return c.id


def _cmd_path(p: str) -> str:
    # MediaMTX zerlegt runOnInit wie eine Shell (Backslash = Escape) → Schrägstriche verwenden
    return '"' + p.replace("\\", "/") + '"'


def test_source_cmd(ffmpeg: str, n: int) -> str:
    """Testbild mit Zeitstempel und leisem Piepton, H.264 ohne B-Frames (WebRTC-tauglich) + Opus."""
    hue = (n * 70) % 360
    return (
        f"{_cmd_path(ffmpeg)} -hide_banner -loglevel error -re "
        f"-f lavfi -i testsrc2=size=1280x720:rate=25 "
        f"-f lavfi -i sine=frequency={440 + n * 110}:beep_factor=4:sample_rate=48000 "
        f"-vf hue=h={hue} -af volume=0.15 "
        f"-c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p -b:v 1500k -g 25 -bf 0 "
        f"-c:a libopus -b:a 48k -ac 1 "
        f"-f rtsp -rtsp_transport tcp rtsp://127.0.0.1:$RTSP_PORT/$MTX_PATH"
    )


def mic_source_cmd(ffmpeg: str, device: str, channel: str) -> str:
    """Mikrofon/Funkempfänger (DirectShow) → Opus mono 48 kHz → MediaMTX. channel: '' gemischt, 'left', 'right'."""
    dev = device.replace("\\", "\\\\").replace('"', '')  # MediaMTX zerlegt wie eine Shell: Backslash verdoppeln
    af = {"left": "pan=mono|c0=c0,", "right": "pan=mono|c0=c1,"}.get(channel, "")
    return (
        f"{_cmd_path(ffmpeg)} -hide_banner -loglevel error -f dshow -audio_buffer_size 40 -i \"audio={dev}\" "
        f"-af \"{af}aresample=48000\" -ac 1 -c:a libopus -b:a 64k -application lowdelay -frame_duration 20 "
        f"-f rtsp -rtsp_transport tcp rtsp://127.0.0.1:$RTSP_PORT/$MTX_PATH"
    )


class MediaServer:
    def __init__(self, settings: Settings, data_dir: Path) -> None:
        self.s = settings
        self.cfg_path = data_dir / "mediamtx.json"
        self.log_path = data_dir / "mediamtx.log"
        self.proc: subprocess.Popen | None = None
        self._stop = False
        #: Detailwerte je Pfad für die Zentrale (Auflösung, Datenrate, Fehler …), aktualisiert mit paths_status()
        self.stats: dict[str, dict[str, Any]] = {}
        self._prev: dict[str, tuple[float, int, int]] = {}  # Pfad → (Zeit, empfangene Bytes, Fehlerbilder)
        self.restarts = 0
        self.started_at: float | None = None
        #: zuletzt geschriebene Pfade – sync_paths() gibt sie MediaMTX auch über die API durch
        self.want_paths: dict[str, Any] = {}
        #: voice of god: where announcements go (talkback.py); "" = off
        self.talkback = ""

    @property
    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def restart(self) -> None:
        """MediaMTX beenden – supervise() startet es nach wenigen Sekunden neu."""
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()

    @property
    def available(self) -> bool:
        return bool(self.s.mediamtx)

    def write_config(self, cameras: list[Camera], names: NameCache | None = None) -> None:
        """names: Rechnernamen der Netz-Mikrofone → IP-Adresse (names.py); MediaMTX bekommt dann die Adresse statt des
        Namens – es findet „….local“ ohne Internet am Router oft nicht."""
        # overridePublisher aus: ein zweites geöffnetes Gerät verdrängt das erste nicht (kein Hin und Her)
        paths: dict[str, Any] = {MONITOR_PATH: {"source": "publisher", "overridePublisher": False}}
        for i, c in enumerate(cameras):
            if c.is_mic:
                if c.rtsp_live:  # Netz-Mikrofon (Raspberry Pi, Audio-Encoder): MediaMTX holt den Ton selbst ab
                    src = names.url_for(c.rtsp_live) if names else c.rtsp_live
                    paths[c.id] = {"source": src, "sourceOnDemand": False,
                                   **({"rtspTransport": "tcp"} if c.rtsp_live.startswith("rtsp") else {})}
                elif self.s.ffmpeg and c.device:
                    paths[c.id] = {"runOnInit": mic_source_cmd(self.s.ffmpeg, c.device, c.channel), "runOnInitRestart": True}
                continue
            if c.kind == "test":
                if not self.s.ffmpeg:
                    continue
                paths[c.id] = {"runOnInit": test_source_cmd(self.s.ffmpeg, i), "runOnInitRestart": True}
            elif c.kind == "browser":
                # Kamera eines anderen Geräts: sendet selbst (WHIP bzw. WebSocket → ffmpeg); die neueste Verbindung gilt
                paths[c.id] = {"source": "publisher", "overridePublisher": True}
            elif c.kind == "usb":
                # Kamera am Laptop: ffmpeg wandelt um; abgesteckt/belegt → MediaMTX startet es immer wieder neu
                if self.s.ffmpeg and c.capture.get("w"):
                    cmd = usb_source_cmd(self.s.ffmpeg, c.capture.get("ref") or c.device, c.capture, c.audio_device,
                                         pick_encoder(self.s.ffmpeg))
                    paths[c.id] = {"runOnInit": cmd, "runOnInitRestart": True}
            elif c.rtsp_live:
                paths[c.id] = {"source": c.rtsp_live, "rtspTransport": "tcp", "sourceOnDemand": False}
                if c.rtsp_record and c.rtsp_record != c.rtsp_live:
                    # Hauptstream für die Aufnahme: nur abholen, solange aufgenommen wird
                    paths[record_path(c)] = {"source": c.rtsp_record, "rtspTransport": "tcp", "sourceOnDemand": True}
        if self.talkback and (vog := path_config(self.s.ffmpeg, names.url_for(self.talkback) if names else self.talkback)):
            paths[VOG_PATH] = vog
        self.want_paths = paths
        cfg = {
            "logLevel": "warn",
            "logDestinations": ["stdout"],
            "api": True, "apiAddress": f"127.0.0.1:{self.s.api_port}",
            "metrics": False, "pprof": False, "playback": False,
            "rtsp": True, "rtspAddress": f"127.0.0.1:{self.s.rtsp_port}", "rtspTransports": ["tcp"],
            "rtmp": False, "srt": False, "moq": False,
            # HLS nur für Zuschauer über den Tunnel. Low-Latency-HLS: der Player holt 200-ms-Teilstücke statt ganzer
            # Segmente – gemessen durch den Cloudflare-Tunnel ca. 1–1,7 s statt 3–5 s mit normalem fMP4-HLS.
            # Safari ohne HTTP/2 spielt es wie normales HLS (nur langsamer); über den Tunnel ist es immer HTTP/2.
            "hls": True, "hlsAddress": f"127.0.0.1:{self.s.hls_port}",
            "hlsVariant": "lowLatency", "hlsSegmentDuration": "1s", "hlsPartDuration": "200ms",
            "hlsAlwaysRemux": True,  # Tunnel-Zuschauer starten sofort
            "webrtc": True, "webrtcAddress": f"127.0.0.1:{self.s.webrtc_port}",
            "webrtcLocalUDPAddress": f":{self.s.webrtc_udp_port}",
            "webrtcLocalTCPAddress": f":{self.s.webrtc_udp_port}",
            "authMethod": "internal",
            "authInternalUsers": [
                {"user": "any", "pass": "", "ips": [],
                 "permissions": [{"action": "publish"}, {"action": "read"}, {"action": "playback"}, {"action": "api"}]},
            ],
            "paths": paths,
        }
        # Atomar ersetzen: MediaMTX lädt die Datei bei Änderungen selbst neu – liest es dabei eine halb geschriebene
        # Datei, behält es die alte Konfiguration (neue Kameras fehlten dann, bis MediaMTX neu startete)
        tmp = self.cfg_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
        # Windows refuses the replacement while another program (MediaMTX, virus scanner) has the file open: try again shortly
        for attempt in range(10):
            try:
                os.replace(tmp, self.cfg_path)
                break
            except PermissionError:
                if attempt == 9:
                    raise
                time.sleep(0.03)

    async def sync_paths(self) -> None:
        """Pfade über die MediaMTX-API angleichen. Auf Windows übernimmt MediaMTX (1.22) Änderungen der Konfigurationsdatei
        nur einmal – danach fehlten neue Kameras, bis es neu startete. Unveränderte Pfade bleiben unberührt (sonst
        würden Kameras und ffmpeg-Quellen neu verbinden)."""
        if not self.running:
            return  # startet mit der Datei
        base = f"http://127.0.0.1:{self.s.api_port}/v3/config/paths"
        try:
            async with httpx.AsyncClient(timeout=3) as cl:
                r = await cl.get(f"{base}/list", params={"itemsPerPage": 1000})
                r.raise_for_status()
                have = {it["name"]: it for it in r.json().get("items", [])}
                for name, want in self.want_paths.items():
                    cur = have.get(name)
                    if cur is None:
                        await cl.post(f"{base}/add/{name}", json=want)
                    elif any(cur.get(k) != v for k, v in want.items()):
                        await cl.post(f"{base}/replace/{name}", json=want)
                for name in have.keys() - self.want_paths.keys():
                    await cl.delete(f"{base}/delete/{name}")
        except Exception:
            pass  # MediaMTX (noch) nicht bereit – es liest beim nächsten Start die Datei

    def _kill_stale(self) -> None:
        """Übrig gebliebenes MediaMTX (Hub zuvor hart beendet) blockiert sonst die Ports."""
        import socket
        with socket.socket() as s:
            s.settimeout(0.3)
            if s.connect_ex(("127.0.0.1", self.s.api_port)) != 0:
                return
        if hasattr(subprocess, "CREATE_NO_WINDOW"):
            subprocess.run(["taskkill", "/F", "/IM", "mediamtx.exe"], capture_output=True)

    def start(self) -> None:
        if not self.available or (self.proc and self.proc.poll() is None):
            return
        self._kill_stale()
        flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
        if self.started_at is not None:
            self.restarts += 1
        # MediaMTX erbt den Log-Handle; unsere Kopie wird gleich wieder geschlossen (sonst bleibt je Neustart einer offen)
        with open(self.log_path, "ab") as log:
            self.proc = subprocess.Popen([self.s.mediamtx, str(self.cfg_path)], stdout=log, stderr=subprocess.STDOUT,
                                         cwd=str(self.cfg_path.parent), creationflags=flags)
        self.started_at = time.time()

    async def supervise(self) -> None:
        """MediaMTX neu starten, falls es sich beendet."""
        while not self._stop:
            if self.available and (self.proc is None or self.proc.poll() is not None):
                self.start()
            await asyncio.sleep(3)

    def stop(self) -> None:
        self._stop = True
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()

    async def paths_status(self) -> dict[str, dict[str, Any]]:
        """Pfadstatus aus der MediaMTX-API: bereit?, Spuren, Zuschauerzahl."""
        try:
            async with httpx.AsyncClient(timeout=2) as cl:
                r = await cl.get(f"http://127.0.0.1:{self.s.api_port}/v3/paths/list")
                r.raise_for_status()
                items = r.json().get("items", [])
        except Exception:
            self.stats = {}
            return {}
        self._update_stats(items)
        return {
            it["name"]: {
                "ready": bool(it.get("ready")),
                "tracks": it.get("tracks", []),
                "readers": it.get("readerCount", len(it.get("readers") or [])),
            }
            for it in items
        }

    def _update_stats(self, items: list[dict[str, Any]]) -> None:
        now = time.time()
        out: dict[str, dict[str, Any]] = {}
        for it in items:
            name = it["name"]
            rx = int(it.get("inboundBytes", it.get("bytesReceived", 0)) or 0)
            err = int(it.get("inboundFramesInError", 0) or 0)
            prev = self._prev.get(name)
            kbps = errs = None
            if prev and now > prev[0] and rx >= prev[1]:
                kbps = round((rx - prev[1]) * 8 / 1000 / (now - prev[0]))
                errs = max(0, err - prev[2])
            self._prev[name] = (now, rx, err)
            video = audio = None
            for t in it.get("tracks2") or []:
                props = t.get("codecProps") or {}
                if video is None and props.get("width"):
                    video = {"codec": t.get("codec"), "width": props.get("width"), "height": props.get("height"),
                             "profile": props.get("profile")}
                elif audio is None and ("channelCount" in props or t.get("codec") in ("Opus", "MPEG-4 Audio", "G711", "LPCM")):
                    audio = {"codec": t.get("codec"), "channels": props.get("channelCount")}
            if video is None:  # ältere MediaMTX-Versionen: nur Codec-Namen
                names = it.get("tracks") or []
                v = next((n for n in names if n in ("H264", "H265", "AV1", "VP8", "VP9", "M-JPEG")), None)
                if v:
                    video = {"codec": v}
            readers: dict[str, int] = {}
            for r in it.get("readers") or []:
                k = {"webRTCSession": "WebRTC", "hlsMuxer": "HLS", "rtspSession": "RTSP", "rtspsSession": "RTSP"}.get(r.get("type"), r.get("type") or "?")
                readers[k] = readers.get(k, 0) + 1
            out[name] = {
                "ready": bool(it.get("ready")),
                "ready_since": it.get("readyTime"),
                "source": (it.get("source") or {}).get("type"),
                "video": video, "audio": audio,
                "kbps": kbps if it.get("ready") else None,
                "errors_total": err, "errors_recent": errs,
                "readers": it.get("readerCount", len(it.get("readers") or [])), "reader_types": readers,
            }
        self.stats = out
