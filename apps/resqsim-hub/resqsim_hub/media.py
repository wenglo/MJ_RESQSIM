"""MediaMTX steuern: Konfiguration aus den Kameras erzeugen, Prozess starten/überwachen, Status abfragen.

MediaMTX holt die RTSP-Streams der Kameras und gibt sie ohne Umkodieren als WebRTC (LAN, < 1 s Verzögerung)
und LL-HLS (über den Tunnel) an den Browser weiter. Der Monitor veröffentlicht sein Display per WHIP auf 'monitor'.
Die HTTP-Schnittstellen hören nur auf 127.0.0.1; der Browser erreicht sie über den Hub (/media/...).
Die Konfiguration wird als JSON geschrieben (gültiges YAML); MediaMTX lädt sie bei Änderungen selbst neu.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from typing import Any

import httpx

from .cameras import Camera
from .settings import Settings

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
        f"-c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p -b:v 1500k -g 50 -bf 0 "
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

    @property
    def available(self) -> bool:
        return bool(self.s.mediamtx)

    def write_config(self, cameras: list[Camera]) -> None:
        # overridePublisher aus: ein zweites geöffnetes Gerät verdrängt das erste nicht (kein Hin und Her)
        paths: dict[str, Any] = {MONITOR_PATH: {"source": "publisher", "overridePublisher": False}}
        for i, c in enumerate(cameras):
            if c.is_mic:
                if self.s.ffmpeg and c.device:
                    paths[c.id] = {"runOnInit": mic_source_cmd(self.s.ffmpeg, c.device, c.channel), "runOnInitRestart": True}
                continue
            if c.kind == "test":
                if not self.s.ffmpeg:
                    continue
                paths[c.id] = {"runOnInit": test_source_cmd(self.s.ffmpeg, i), "runOnInitRestart": True}
            elif c.rtsp_live:
                paths[c.id] = {"source": c.rtsp_live, "rtspTransport": "tcp", "sourceOnDemand": False}
                if c.rtsp_record and c.rtsp_record != c.rtsp_live:
                    # Hauptstream für die Aufnahme: nur abholen, solange aufgenommen wird
                    paths[record_path(c)] = {"source": c.rtsp_record, "rtspTransport": "tcp", "sourceOnDemand": True}
        cfg = {
            "logLevel": "warn",
            "logDestinations": ["stdout"],
            "api": True, "apiAddress": f"127.0.0.1:{self.s.api_port}",
            "metrics": False, "pprof": False, "playback": False,
            "rtsp": True, "rtspAddress": f"127.0.0.1:{self.s.rtsp_port}", "rtspTransports": ["tcp"],
            "rtmp": False, "srt": False, "moq": False,
            "hls": True, "hlsAddress": f"127.0.0.1:{self.s.hls_port}", # HLS nur für Zuschauer über den Tunnel: normales fMP4-HLS (robust, auch iOS; ca. 3 s Verzögerung)
            "hlsVariant": "fmp4", "hlsSegmentDuration": "1s",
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
        self.cfg_path.write_text(json.dumps(cfg, indent=2), encoding="utf-8")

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
        log = open(self.log_path, "ab")
        flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
        self.proc = subprocess.Popen([self.s.mediamtx, str(self.cfg_path)], stdout=log, stderr=subprocess.STDOUT,
                                     cwd=str(self.cfg_path.parent), creationflags=flags)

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
            return {}
        return {
            it["name"]: {
                "ready": bool(it.get("ready")),
                "tracks": it.get("tracks", []),
                "readers": it.get("readerCount", len(it.get("readers") or [])),
            }
            for it in items
        }
