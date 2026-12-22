"""Kameras: Speicherung (data/cameras.json), ONVIF-Abfrage und Suche im Netz (WS-Discovery).

Ablauf wie in main.ipynb, nur automatisiert: IP (+ ONVIF-Port, Benutzer, Passwort) → Geräteinfo →
Profile → RTSP-Adressen. Der kleinste Stream (Substream) dient der Live-Ansicht, der größte der Aufnahme.
"""
from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import re
import secrets
import socket
import threading
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit, urlunsplit

MAX_CAMERAS = 5
MAX_MICS = 4


@dataclass
class Camera:
    id: str                      # MediaMTX-Pfad, z. B. cam1
    name: str = ""
    kind: str = "onvif"          # onvif | rtsp | test | usb (Kamera am Laptop) | browser (Kamera eines anderen Geräts, sendet
                                 # über den Browser) | mic (Mikrofon/Funkempfänger am Laptop, nur Ton)
    ip: str = ""
    onvif_port: int = 80
    user: str = ""
    password: str = ""
    rtsp_live: str = ""          # Substream (Live-Kachel)
    rtsp_record: str = ""        # Mainstream (Aufnahme, ab M2)
    info: dict[str, Any] = field(default_factory=dict)
    device: str = ""             # mic/usb: Windows-Aufnahmegerät (DirectShow-Kennung)
    channel: str = ""            # mic: "" = beide Kanäle gemischt, "left" | "right" = nur ein Kanal (2 Sender an 1 Empfänger)
    res: str = ""                # usb: gewünschte Auflösung "720p" | "1080p" (Höchstwert)
    audio_device: str = ""       # usb: Mikrofon dazu (DirectShow-Kennung), "" = ohne Ton
    capture: dict[str, Any] = field(default_factory=dict)  # usb: gewähltes Format {codec, pix, w, h, fps} und Gerätename (ref)
    send_token: str = ""         # browser: Sende-Schlüssel – erlaubt nur das Senden auf diese eine Kamera
    delay_ms: int = 0            # so viel später als der Monitor zeigt diese Kamera dasselbe Ereignis (Abgleich in der
                                 # Zentrale); das Publikum verzögert alle anderen Quellen entsprechend (gemeinsamer Takt)

    @property
    def is_mic(self) -> bool:
        return self.kind == "mic"

    def public(self) -> dict[str, Any]:
        """Für den Browser: ohne Passwort und ohne Zugangsdaten in den URLs."""
        d = asdict(self)
        d.pop("password")
        d.pop("send_token")  # steht nur im Link der Zentrale
        d["rtsp_live"] = strip_credentials(self.rtsp_live)
        d["rtsp_record"] = strip_credentials(self.rtsp_record)
        return d


def with_credentials(uri: str, user: str, password: str) -> str:
    """Benutzer/Passwort in eine RTSP-URL einsetzen (viele Kameras liefern sie ohne)."""
    if not uri or not user:
        return uri
    p = urlsplit(uri)
    if p.username:
        return uri
    host = p.hostname or ""
    if p.port:
        host = f"{host}:{p.port}"
    netloc = f"{quote(user, safe='')}:{quote(password, safe='')}@{host}"
    return urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment))


def strip_credentials(uri: str) -> str:
    if not uri:
        return uri
    p = urlsplit(uri)
    if not p.username:
        return uri
    host = p.hostname or ""
    if p.port:
        host = f"{host}:{p.port}"
    return urlunsplit((p.scheme, host, p.path, p.query, p.fragment))


class CameraStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self.cameras: list[Camera] = []
        self.load()

    def load(self) -> None:
        if self.path.exists():
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            self.cameras = [Camera(**c) for c in raw.get("cameras", [])]

    def save(self) -> None:
        with self._lock:
            self.path.write_text(json.dumps({"cameras": [asdict(c) for c in self.cameras]}, indent=2), encoding="utf-8")

    def get(self, cam_id: str) -> Camera | None:
        return next((c for c in self.cameras if c.id == cam_id), None)

    def free_id(self, mic: bool = False) -> str:
        used = {c.id for c in self.cameras}
        prefix, n = ("mic", MAX_MICS) if mic else ("cam", MAX_CAMERAS)
        for i in range(1, n + 1):
            if f"{prefix}{i}" not in used:
                return f"{prefix}{i}"
        raise ValueError(f"Höchstens {MAX_MICS} Mikrofone möglich." if mic else f"Höchstens {MAX_CAMERAS} Kameras möglich.")

    def upsert(self, cam: Camera) -> Camera:
        existing = self.get(cam.id)
        if existing:
            self.cameras[self.cameras.index(existing)] = cam
        else:
            same = [c for c in self.cameras if c.is_mic == cam.is_mic]
            if len(same) >= (MAX_MICS if cam.is_mic else MAX_CAMERAS):
                raise ValueError(f"Höchstens {MAX_MICS} Mikrofone möglich." if cam.is_mic else f"Höchstens {MAX_CAMERAS} Kameras möglich.")
            self.cameras.append(cam)
        self.save()
        return cam

    def remove(self, cam_id: str) -> None:
        self.cameras = [c for c in self.cameras if c.id != cam_id]
        self.save()

    def reorder(self, ids: list[str]) -> None:
        order = {cid: i for i, cid in enumerate(ids)}
        self.cameras.sort(key=lambda c: order.get(c.id, 99))
        self.save()


# ───────── Mikrofone und USB-Kameras (Aufnahmegeräte des Laptops) ─────────
def list_audio_devices(ffmpeg: str | None) -> list[dict[str, str]]:
    """Windows-Aufnahmegeräte (Ton) über DirectShow: [{name, device}] – device ist die eindeutige Kennung (@device_cm_…)."""
    return list_dshow_devices(ffmpeg, "audio")


def list_dshow_devices(ffmpeg: str | None, want: str) -> list[dict[str, str]]:
    """DirectShow-Geräte einer Art ('audio' | 'video'): [{name, device}] – device ist die eindeutige Kennung."""
    import re
    import subprocess
    if not ffmpeg:
        return []
    flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
    try:
        raw = subprocess.run([ffmpeg, "-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"],
                             capture_output=True, timeout=10, creationflags=flags).stderr
        try:
            out = raw.decode("utf-8")
        except UnicodeDecodeError:  # ffmpeg unter Windows: ANSI-Codepage
            out = raw.decode("mbcs" if hasattr(subprocess, "CREATE_NO_WINDOW") else "latin-1", "replace")
    except Exception:
        return []
    devices: list[dict[str, str]] = []
    pending: str | None = None
    for line in out.splitlines():
        m = re.search(r'"([^"]+)" \((audio|video)\)', line)
        if m:
            pending = m.group(1) if m.group(2) == want else None
            continue
        m = re.search(r'Alternative name "([^"]+)"', line)
        if m and pending:
            devices.append({"name": pending, "device": m.group(1)})
            pending = None
    return devices


# ───────── ONVIF ─────────

def _attr(obj: Any, *path: str) -> Any:
    for p in path:
        if obj is None:
            return None
        obj = getattr(obj, p, None)
    return obj


STREAM_DENIED = ("Die Kamera sperrt den Videostream. In der Kamera-App ONVIF einschalten und das dort vergebene "
                 "Passwort hier eintragen (bei manchen Kameras nach jedem Neustart nötig).")


class StreamDenied(RuntimeError):
    """ONVIF-Anmeldung geklappt, aber die Kamera verweigert den RTSP-Stream (401/403)."""


def _rtsp_auth(challenge: str, method: str, url: str, user: str, password: str) -> str:
    """Authorization-Kopfzeile zu einer WWW-Authenticate-Aufforderung (Basic oder Digest, RFC 2617)."""
    if challenge.lower().startswith("basic"):
        return "Basic " + base64.b64encode(f"{user}:{password}".encode()).decode()
    p = dict(re.findall(r'(\w+)="?([^",]*)"?', challenge))
    md5 = lambda s: hashlib.md5(s.encode()).hexdigest()  # noqa: E731 - MD5 ist von RTSP-Digest vorgeschrieben
    ha1, ha2 = md5(f"{user}:{p.get('realm', '')}:{password}"), md5(f"{method}:{url}")
    out = f'Digest username="{user}", realm="{p.get("realm", "")}", nonce="{p.get("nonce", "")}", uri="{url}"'
    if "auth" in p.get("qop", "").split(","):
        cnonce = secrets.token_hex(8)
        resp = md5(f"{ha1}:{p.get('nonce', '')}:00000001:{cnonce}:auth:{ha2}")
        out += f', qop=auth, nc=00000001, cnonce="{cnonce}"'
    else:
        resp = md5(f"{ha1}:{p.get('nonce', '')}:{ha2}")
    out += f', response="{resp}"'
    if "opaque" in p:
        out += f', opaque="{p["opaque"]}"'
    return out


def rtsp_status(uri: str, user: str, password: str, timeout: float = 4.0) -> int | None:
    """RTSP-DESCRIBE auf den Stream (bei 401 mit Anmeldung). Statuscode der letzten Antwort; None = nicht prüfbar."""
    url = strip_credentials(uri)
    parts = urlsplit(url)
    if parts.scheme != "rtsp" or not parts.hostname:
        return None

    def ask(sock: socket.socket, cseq: int, auth: str = "") -> tuple[int, str]:
        head = f"DESCRIBE {url} RTSP/1.0\r\nCSeq: {cseq}\r\nAccept: application/sdp\r\nUser-Agent: RESQSIM\r\n"
        sock.sendall((head + (f"Authorization: {auth}\r\n" if auth else "") + "\r\n").encode())
        data = b""
        while b"\r\n\r\n" not in data and len(data) < 16384:
            chunk = sock.recv(4096)
            if not chunk:
                break
            data += chunk
        lines = data.decode(errors="replace").split("\r\n")
        m = re.match(r"RTSP/\d\.\d (\d{3})", lines[0])
        if not m:
            raise OSError("keine RTSP-Antwort")
        challenges = [ln.split(":", 1)[1].strip() for ln in lines[1:] if ln.lower().startswith("www-authenticate:")]
        best = next((c for c in challenges if c.lower().startswith("digest")), challenges[0] if challenges else "")
        return int(m.group(1)), best

    try:
        with socket.create_connection((parts.hostname, parts.port or 554), timeout=timeout) as sock:
            sock.settimeout(timeout)
            code, challenge = ask(sock, 1)
            if code == 401 and challenge and user:
                code, _ = ask(sock, 2, _rtsp_auth(challenge, "DESCRIBE", url, user, password))
            return code
    except OSError:
        return None


def probe_onvif(ip: str, port: int, user: str, password: str, timeout: int = 8) -> dict[str, Any]:
    """Kamera per ONVIF abfragen. Liefert Geräteinfo, alle Profile und die gewählten Live-/Aufnahme-Streams."""
    from onvif import ONVIFClient  # spät importieren: lädt WSDL, dauert etwas

    # schneller Vorab-Test statt langer ONVIF-Wiederholungen
    try:
        with socket.create_connection((ip, port), timeout=3):
            pass
    except OSError:
        raise RuntimeError(f"{ip}:{port} antwortet nicht. Ist die Kamera an, im selben Netz, und stimmt der ONVIF-Port "
                           f"(oft 80, 8000 oder 8080)?") from None

    cam = ONVIFClient(ip, port, user or None, password or None, timeout=timeout)
    info = cam.devicemgmt().GetDeviceInformation()
    media = cam.media()
    profiles = []
    for prof in media.GetProfiles():
        try:
            uri = media.GetStreamUri(
                ProfileToken=prof.token,
                StreamSetup={"Stream": "RTP-Unicast", "Transport": {"Protocol": "RTSP"}},
            ).Uri
        except Exception as e:  # einzelne Profile ohne RTSP überspringen
            profiles.append({"name": str(prof.Name), "token": str(prof.token), "error": str(e)})
            continue
        res = _attr(prof, "VideoEncoderConfiguration", "Resolution")
        w, h = int(_attr(res, "Width") or 0), int(_attr(res, "Height") or 0)
        profiles.append({
            "name": str(prof.Name), "token": str(prof.token), "uri": str(uri), "width": w, "height": h,
            "encoding": str(_attr(prof, "VideoEncoderConfiguration", "Encoding") or ""),
            "audio": _attr(prof, "AudioEncoderConfiguration") is not None,
        })
    usable = [p for p in profiles if p.get("uri")]
    if not usable:
        raise RuntimeError("Die Kamera liefert keine RTSP-Adresse.")
    by_size = sorted(usable, key=lambda p: p["width"] * p["height"])
    # ONVIF-Anmeldung allein genügt nicht: manche Kameras sperren den Videostream (RTSP 403), bis in der Hersteller-App
    # ONVIF eingeschaltet und ein Passwort vergeben ist – sonst „hinzugefügt“, aber nie ein Bild
    if rtsp_status(by_size[0]["uri"], user, password) in (401, 403):
        raise StreamDenied(STREAM_DENIED)
    return {
        "info": {
            "manufacturer": str(info.Manufacturer), "model": str(info.Model),
            "firmware": str(info.FirmwareVersion), "serial": str(_attr(info, "SerialNumber") or ""),
        },
        "profiles": profiles,
        "live": by_size[0],
        "record": by_size[-1],
    }


def local_ipv4() -> list[str]:
    ips = set()
    try:
        for res in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(res[4][0])
    except OSError:
        pass
    try:  # Schnittstelle der Standardroute
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith("127."))


def discover(timeout: int = 3) -> list[dict[str, Any]]:
    """ONVIF-Kameras im lokalen Netz suchen (WS-Discovery) – auf jeder Netzwerkschnittstelle."""
    from onvif import ONVIFDiscovery

    found: dict[str, dict[str, Any]] = {}
    for ip in local_ipv4() or [None]:
        try:
            for d in ONVIFDiscovery(timeout=timeout, interface=ip).discover():
                key = f"{d.get('host')}:{d.get('port')}"
                scopes = d.get("scopes") or []
                name = next((s.rsplit("/", 1)[-1] for s in scopes if "/name/" in s), "")
                hw = next((s.rsplit("/", 1)[-1] for s in scopes if "/hardware/" in s), "")
                found[key] = {"host": d.get("host"), "port": d.get("port"), "name": name, "hardware": hw, "via": ip}
        except Exception:
            continue
    return list(found.values())


#: Netz-Mikrofon: Quellen, die MediaMTX selbst abholen kann (Raspberry Pi mit MediaMTX, Audio-over-IP-Encoder …)
NET_SOURCE_SCHEMES = ("rtsp", "rtsps", "rtmp", "rtmps", "srt", "udp+mpegts", "http", "https")
NET_SOURCE_PORTS = {"rtsp": 554, "rtsps": 322, "rtmp": 1935, "rtmps": 443, "http": 80, "https": 443}


def net_source_ok(url: str) -> bool:
    """Adresse eines Netz-Mikrofons, z. B. rtsp://resqsim-pi.local:8554/mic1 (Schema aus NET_SOURCE_SCHEMES, mit Host)."""
    try:
        p = urlsplit(url.strip())
        p.port  # noqa: B018 - raises ValueError for a broken port, e.g. "192.168.1.36::8554" (MediaMTX: "no such host")
    except ValueError:
        return False
    return p.scheme in NET_SOURCE_SCHEMES and bool(p.hostname)


def rtsp_endpoint(c: Camera) -> tuple[str, int] | None:
    """Host und Port, unter dem die Kamera ihren Live-Stream anbietet (für die Erreichbarkeitsmessung)."""
    if c.kind in ("test", "usb", "browser") or not c.rtsp_live:
        return None
    p = urlsplit(c.rtsp_live)
    if not p.hostname or p.scheme in ("srt", "udp+mpegts"):  # UDP: kein TCP-Verbindungsaufbau zum Messen
        return None
    return p.hostname, p.port or NET_SOURCE_PORTS.get(p.scheme, 554)


class Reachability:
    """Misst alle paar Sekunden die Antwortzeit (TCP-Verbindungsaufbau zum RTSP-Port) jeder Kamera.

    Die WLAN-Signalstärke liefern Kameras nicht einheitlich – Antwortzeit und Aussetzer zeigen aber zuverlässig,
    ob die Verbindung stabil ist (WLAN-Kameras: schwankende/hohe Werte, Aussetzer).
    """

    WINDOW = 12  # letzte Messungen (bei 5 s ≈ 1 Minute)

    def __init__(self) -> None:
        self.samples: dict[str, list[float | None]] = {}
        self.target: dict[str, str] = {}

    async def measure(self, host: str, port: int, timeout: float = 2.0) -> float | None:
        import asyncio
        import time
        t0 = time.perf_counter()
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
        except Exception:
            return None
        ms = (time.perf_counter() - t0) * 1000
        w.close()
        with contextlib.suppress(Exception):
            await w.wait_closed()
        return ms

    async def run_once(self, cameras: list[Camera]) -> None:
        import asyncio
        targets = {c.id: ep for c in cameras if (ep := rtsp_endpoint(c))}
        for gone in set(self.samples) - set(targets):
            self.samples.pop(gone, None)
            self.target.pop(gone, None)
        results = await asyncio.gather(*(self.measure(h, p) for h, p in targets.values()))
        for (cid, (h, p)), ms in zip(targets.items(), results, strict=True):
            t = f"{h}:{p}"
            if self.target.get(cid) != t:  # Adresse geändert → neu beginnen
                self.samples[cid] = []
                self.target[cid] = t
            buf = self.samples.setdefault(cid, [])
            buf.append(ms)
            del buf[:-self.WINDOW]

    def summary(self) -> dict[str, dict[str, Any]]:
        out = {}
        for cid, buf in self.samples.items():
            ok = [x for x in buf if x is not None]
            out[cid] = {
                "target": self.target.get(cid),
                "last_ms": round(buf[-1], 1) if buf and buf[-1] is not None else None,
                "avg_ms": round(sum(ok) / len(ok), 1) if ok else None,
                "max_ms": round(max(ok), 1) if ok else None,
                "loss_pct": round(100 * (len(buf) - len(ok)) / len(buf)) if buf else None,
                "samples": len(buf),
            }
        return out
