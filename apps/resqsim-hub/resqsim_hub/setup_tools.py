"""Werkzeuge für den Aufbau (Zentrale): Ereignisprotokoll, Netzwerk-Check, Diagnosepaket, Kamera-Standbilder,
Aufbau-Profile und das Wiederfinden einer Kamera mit neuer IP-Adresse.
"""
from __future__ import annotations

import asyncio
import io
import json
import re
import socket
import subprocess
import time
import zipfile
from collections import deque
from dataclasses import asdict
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

from . import autosetup
from .cameras import Camera, discover, probe_onvif

# ───────── Ereignisprotokoll ─────────


class EventLog:
    """Die letzten Ereignisse (wer kam/ging, Bild da/weg, Kamera antwortet nicht …) – nur im Speicher.

    level: ok (grün), warn (gelb), bad (rot), info (grau).
    """

    def __init__(self, maxlen: int = 200) -> None:
        self.items: deque[dict[str, Any]] = deque(maxlen=maxlen)

    def add(self, level: str, text: str) -> None:
        self.items.append({"t": int(time.time() * 1000), "level": level, "text": text})

    def list(self, n: int = 80) -> list[dict[str, Any]]:
        return list(self.items)[-n:][::-1]


ROLE_NAME = {"monitor": "Monitor", "device": "Monitor", "instructor": "Instruktor", "audience": "Publikum", "center": "Zentrale"}


def client_key(c: dict[str, Any]) -> tuple:
    return (c["role"], c["device"], c["ip"], c["since"])


def client_events(log: EventLog, before: dict[tuple, dict[str, Any]], now: list[dict[str, Any]]) -> dict[tuple, dict[str, Any]]:
    """An-/Abmeldungen der Ansichten ins Protokoll; die Zentrale selbst nicht (sie öffnet sich ständig neu), ebenso die
    Handys der Beobachter (melden sich bei jedem Sperren ab und an)."""
    cur = {client_key(c): c for c in now if c["role"] not in ("viewer", "center", "observer")}
    for k, c in cur.items():
        if k not in before:
            via = " über Internet" if c.get("remote") else ""
            log.add("ok", f"{ROLE_NAME.get(c['role'], c['role'])} verbunden · {c['device']}{via}")
    for k, c in before.items():
        if k not in cur:
            log.add("warn" if c["role"] in ("device", "monitor", "instructor") else "info",
                    f"{ROLE_NAME.get(c['role'], c['role'])} getrennt · {c['device']}")
    return cur


# ───────── Netzwerk-Check ─────────

def wlan_ssid() -> str | None:
    """Name des WLANs, in dem der Laptop hängt (Windows: netsh). None, wenn per Kabel oder unbekannt."""
    if not hasattr(subprocess, "CREATE_NO_WINDOW"):
        return None
    try:
        raw = subprocess.run(["netsh", "wlan", "show", "interfaces"], capture_output=True, timeout=4,
                             creationflags=subprocess.CREATE_NO_WINDOW).stdout
    except Exception:
        return None
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:  # Konsolen-Codepage (z. B. 850)
        text = raw.decode("oem", "replace")
    m = re.search(r"^\s*SSID\s*:\s*(.+?)\s*$", text, re.M)
    return m.group(1) if m else None


async def tcp_ok(host: str, port: int, timeout: float = 3.0) -> bool:
    try:
        _, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
    except Exception:
        return False
    w.close()
    return True


async def network_check(lan: list[str], cameras: list[Camera], reach: dict[str, dict[str, Any]],
                        clients: list[dict[str, Any]], tunnel_on: bool, tunnel_url: str | None) -> dict[str, Any]:
    """Prüft der Reihe nach, was im Netz für das Training nötig ist; jede Zeile mit Erklärung bzw. Abhilfe."""
    ssid = await asyncio.to_thread(wlan_ssid)
    internet, port7844 = await asyncio.gather(tcp_ok("1.1.1.1", 443), tcp_ok("region1.v2.argotunnel.com", 7844))
    checks: list[dict[str, Any]] = []

    def add(level: str, title: str, text: str, fix: str = "") -> None:
        checks.append({"level": level, "title": title, "text": text, "fix": fix})

    if lan:
        add("ok", "Laptop im Netz", f"{'WLAN „' + ssid + '“' if ssid else 'Netzwerk'} · {', '.join(lan)}")
    else:
        add("bad", "Laptop im Netz", "Keine Netzwerkverbindung gefunden.", "WLAN verbinden oder Netzwerkkabel anstecken.")

    cams = [c for c in cameras if c.kind in ("onvif", "rtsp")]
    if cams:
        dead = [c.name for c in cams if (reach.get(c.id) or {}).get("samples") and (reach.get(c.id) or {}).get("avg_ms") is None]
        if dead:
            add("bad", "Kameras erreichbar", f"{len(cams) - len(dead)} von {len(cams)} antworten – keine Antwort: {', '.join(dead)}",
                "Strom und Netzwerkkabel prüfen. Hat die Kamera eine neue Adresse, in der Kameraliste „Suchen“ wählen.")
        else:
            add("ok", "Kameras erreichbar", f"{len(cams)} von {len(cams)} antworten im Netz")

    local = [c for c in clients if not c.get("remote") and c.get("ip") not in ("127.0.0.1", "::1", "")]
    if local:
        add("ok", "Geräte erreichen den Laptop", f"{len(local)} Gerät(e) im Netz verbunden ({', '.join(sorted({c['device'] for c in local}))})")
    else:
        add("info", "Geräte erreichen den Laptop", "Noch kein anderes Gerät verbunden – zum Testen einen QR-Code scannen.",
            "Lädt die Seite am Gerät nicht, obwohl es im selben WLAN ist, blockiert das WLAN Geräte untereinander "
            "(„Client-Isolation“, typisch für Gäste-WLANs). Abhilfe: eigenen Router verwenden, die Isolation im Router "
            "ausschalten – oder unter „Geräte verbinden“ auf „Internet“ umschalten.")

    add("ok" if internet else "warn", "Internet", "erreichbar" if internet else "nicht erreichbar – nur das lokale Netz funktioniert",
        "" if internet else "Für den Zugang über Internet braucht der Laptop eine Internetverbindung.")
    if internet:
        if tunnel_url:
            add("ok", "Öffentlicher Zugang", "läuft")
        elif port7844:
            add("ok" if not tunnel_on else "info", "Öffentlicher Zugang", "möglich (Port 7844 offen)" if not tunnel_on else "startet …")
        else:
            add("warn", "Öffentlicher Zugang", "Port 7844 ist gesperrt – der Zugang über Internet funktioniert in diesem Netz nicht.",
                "Anderes Netz verwenden (z. B. Handy-Hotspot) oder die IT bitten, Port 7844 ausgehend freizugeben.")
    return {"ssid": ssid, "checks": checks, "at": int(time.time() * 1000)}


# ───────── Diagnosepaket ─────────

_CRED_RE = re.compile(r"(rtsp://)[^/@\s\"']+@")


def redact(text: str) -> str:
    """Zugangsdaten in RTSP-Adressen unkenntlich machen."""
    return _CRED_RE.sub(r"\1***@", text)


def diagnostics_zip(data_dir: Path, system: dict[str, Any], events: list[dict[str, Any]], cameras: list[dict[str, Any]]) -> bytes:
    """ZIP mit Systemzustand, Ereignissen, Kameraliste (ohne Passwörter) und den Logdateien (je max. 2 MB, letzte Zeilen)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("system.json", redact(json.dumps(system, indent=2, ensure_ascii=False)))
        z.writestr("ereignisse.json", json.dumps(events, indent=2, ensure_ascii=False))
        z.writestr("kameras.json", redact(json.dumps(cameras, indent=2, ensure_ascii=False)))
        for f in [*sorted(data_dir.glob("*.log")), data_dir / "mediamtx.json"]:
            if not f.exists():
                continue
            raw = f.read_bytes()[-2_000_000:]
            z.writestr(f"logs/{f.name}", redact(raw.decode("utf-8", "replace")))
    return buf.getvalue()


# ───────── Kamera-Standbilder ─────────

class Snapshots:
    """Ein JPEG je Kamera aus dem Live-Stream in MediaMTX (ffmpeg, 1 Bild), kurz zwischengespeichert.

    Für die Zentrale reicht ein Standbild alle paar Sekunden – man sieht Bildausschnitt und Schieflage,
    ohne dass Laptop und Netz mehrere Live-Videos tragen müssen.
    """

    TTL = 4.0

    def __init__(self, ffmpeg: str | None, rtsp_port: int) -> None:
        self.ffmpeg = ffmpeg
        self.rtsp_port = rtsp_port
        self.cache: dict[str, tuple[float, bytes]] = {}
        self.locks: dict[str, asyncio.Lock] = {}

    async def get(self, path: str) -> bytes | None:
        if not self.ffmpeg:
            return None
        hit = self.cache.get(path)
        if hit and time.time() - hit[0] < self.TTL:
            return hit[1]
        async with self.locks.setdefault(path, asyncio.Lock()):
            hit = self.cache.get(path)
            if hit and time.time() - hit[0] < self.TTL:
                return hit[1]
            flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
            proc = await asyncio.create_subprocess_exec(
                self.ffmpeg, "-hide_banner", "-loglevel", "error", "-rtsp_transport", "tcp",
                "-i", f"rtsp://127.0.0.1:{self.rtsp_port}/{path}", "-frames:v", "1", "-vf", "scale=640:-2",
                "-q:v", "6", "-f", "image2", "-c:v", "mjpeg", "pipe:1",
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, creationflags=flags)
            try:
                out, _ = await asyncio.wait_for(proc.communicate(), 8)
            except asyncio.TimeoutError:  # unter Python 3.10 nicht dasselbe wie TimeoutError
                proc.kill()
                return None
            if not out:
                return None
            self.cache[path] = (time.time(), out)
            return out


# ───────── Aufbau-Profile ─────────

_SLUG_RE = re.compile(r"[^a-z0-9]+")


class Profiles:
    """Aufbau-Profile in data/profiles/<id>.json: Kameras (mit Zugangsdaten – bleiben auf diesem Laptop) und Mikrofone."""

    def __init__(self, root: Path) -> None:
        self.root = root
        root.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def slug(name: str) -> str:
        s = name.lower().translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"}))
        return _SLUG_RE.sub("-", s).strip("-")[:40] or "profil"

    def path(self, pid: str) -> Path:
        if not re.fullmatch(r"[a-z0-9-]{1,40}", pid):
            raise KeyError(pid)
        return self.root / f"{pid}.json"

    def list(self) -> list[dict[str, Any]]:
        out = []
        for f in self.root.glob("*.json"):
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            cams = [Camera(**c) for c in d.get("cameras", [])]
            out.append({
                "id": f.stem, "name": d.get("name") or f.stem, "saved_ms": d.get("saved_ms", 0), "used_ms": d.get("used_ms"),
                "items": [{"name": c.name, "kind": c.kind, "ip": c.ip, "model": c.info.get("model", ""),
                           "channel": c.channel} for c in cams],
            })
        return sorted(out, key=lambda p: -(p.get("used_ms") or p["saved_ms"]))

    def save(self, name: str, cameras: list[Camera]) -> dict[str, Any]:
        name = name.strip()[:60]
        if not name:
            raise ValueError("Bitte einen Namen angeben.")
        pid = self.slug(name)
        self.path(pid).write_text(json.dumps({"name": name, "saved_ms": int(time.time() * 1000),
                                              "cameras": [asdict(c) for c in cameras]}, indent=2), encoding="utf-8")
        return {"id": pid, "name": name}

    def load(self, pid: str) -> tuple[str, list[Camera]]:
        f = self.path(pid)
        if not f.exists():
            raise KeyError(pid)
        d = json.loads(f.read_text(encoding="utf-8"))
        d["used_ms"] = int(time.time() * 1000)
        f.write_text(json.dumps(d, indent=2), encoding="utf-8")
        return d.get("name") or pid, [Camera(**c) for c in d.get("cameras", [])]

    def delete(self, pid: str) -> None:
        self.path(pid).unlink(missing_ok=True)


# ───────── Kamera mit neuer IP-Adresse wiederfinden ─────────

def relocate(cam: Camera, taken: set[str], scan: bool = True) -> dict[str, Any] | None:
    """Sucht eine Kamera mit derselben Seriennummer unter einer anderen Adresse: ONVIF-Discovery und – mit scan –
    die Ersatzsuche in kleinen lokalen Netzen (autosetup.py; für Kameras, die nicht auf WS-Discovery antworten).

    Ohne gespeicherte Seriennummer: dasselbe Modell, aber nur wenn es genau eines im Netz gibt.
    """
    serial = (cam.info or {}).get("serial", "")
    model = (cam.info or {}).get("model", "")
    found = discover()
    if scan:
        found = autosetup.merge_found(found, asyncio.run(autosetup.scan_onvif(autosetup.scan_hosts(autosetup.lan_networks()))))
    candidates = [d for d in found if d.get("host") and d["host"] != cam.ip and d["host"] not in taken]
    matches = []
    for d in candidates:
        try:
            res = probe_onvif(d["host"], int(d.get("port") or 80), cam.user, cam.password, timeout=5)
        except Exception:
            continue
        info = res["info"]
        if serial and info.get("serial") == serial:
            return {"ip": d["host"], "port": int(d.get("port") or 80), "model": info.get("model", "")}
        if not serial and model and info.get("model") == model:
            matches.append({"ip": d["host"], "port": int(d.get("port") or 80), "model": model})
    return matches[0] if len(matches) == 1 else None


def with_host(uri: str, host: str) -> str:
    """RTSP-Adresse auf einen neuen Host umschreiben (Port, Pfad und Zugangsdaten bleiben)."""
    if not uri:
        return uri
    p = urlsplit(uri)
    netloc = host + (f":{p.port}" if p.port else "")
    if p.username:
        creds = p.netloc.rsplit("@", 1)[0]
        netloc = f"{creds}@{netloc}"
    return urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment))


def own_ip_ok(ip: str) -> bool:
    try:
        socket.inet_aton(ip)
        return True
    except OSError:
        return False
