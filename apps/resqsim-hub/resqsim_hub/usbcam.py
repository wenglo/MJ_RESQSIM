"""USB-Kameras am Laptop (Webcam, HDMI-Capture-Stick): DirectShow → ffmpeg → H.264 (+ Opus) → MediaMTX.

Gleicher Weg wie die Mikrofone (media.mic_source_cmd), nur mit Bild. Ab MediaMTX ist eine USB-Kamera eine Kamera wie jede
andere (Publikum, Fokus, Aufnahme, Wiedergabe). Es gibt nur einen Stream: er wird einmal in guter Qualität umgewandelt und
dient Live-Bild und Aufnahme.

- Format: Webcams liefern hohe Auflösungen mit voller Bildrate meist nur als MJPEG (unkomprimiert z. B. 720p mit 7,5 fps).
  pick_mode() wählt beim Einrichten das beste Format bis zur gewünschten Höhe (720p/1080p), flüssig (≥ 24 fps) vor groß.
- Encoder: Hardware (NVIDIA, Intel, AMD), wenn er auf diesem Laptop wirklich funktioniert (kurzer Probelauf), sonst
  libx264. Immer ohne B-Frames (WebRTC) und mit Schlüsselbild alle 2 s.
- Abgesteckt oder von einem anderen Programm belegt (Teams, Zoom, Kamera-App): ffmpeg endet, MediaMTX startet es immer wieder
  neu (runOnInitRestart) – sobald die Kamera frei bzw. wieder da ist, kommt das Bild von selbst.
"""
from __future__ import annotations

import re
import subprocess
import sys
import threading
import time
from typing import Any

from .cameras import list_dshow_devices

_NO_WINDOW = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0

#: Datenrate je Bildhöhe (kbit/s): einmal umgewandelt für Live-Bild und Aufnahme
BITRATE = {1080: 5000, 720: 3000, 0: 1500}
#: wählbare Auflösungen (Höchstwert; die Kamera bekommt das beste Format bis dahin)
RESOLUTIONS = {"720p": 720, "1080p": 1080}


def list_video_devices(ffmpeg: str | None) -> list[dict[str, str]]:
    """USB-Kameras und Capture-Sticks (DirectShow): [{name, device}]."""
    return list_dshow_devices(ffmpeg, "video")


def device_ref(devices: list[dict[str, str]], device: str) -> str:
    """Wie ffmpeg die Kamera öffnet: der Name, solange er eindeutig ist (übersteht einen anderen USB-Anschluss),
    sonst die eindeutige Kennung (zwei gleiche Kameras)."""
    d = next((x for x in devices if x["device"] == device), None)
    if d and sum(1 for x in devices if x["name"] == d["name"]) == 1:
        return d["name"]
    return device


# ───────── Formate der Kamera ─────────
_MODE = re.compile(r"(?:vcodec=(\w+)|pixel_format=(\w+))\s+min s=\d+x\d+ fps=[\d.]+ max s=(\d+)x(\d+) fps=([\d.]+)")


def parse_modes(text: str) -> list[dict[str, Any]]:
    """Ausgabe von „ffmpeg -f dshow -list_options true“ → [{codec | pix, w, h, fps}] (ohne Doppelte)."""
    seen: set[tuple] = set()
    modes: list[dict[str, Any]] = []
    for m in _MODE.finditer(text):
        codec, pix, w, h, fps = m.group(1), m.group(2), int(m.group(3)), int(m.group(4)), float(m.group(5))
        key = (codec, pix, w, h, fps)
        if key in seen:
            continue
        seen.add(key)
        modes.append({"codec": codec or "", "pix": pix or "", "w": w, "h": h, "fps": fps})
    return modes


def list_modes(ffmpeg: str, ref: str) -> list[dict[str, Any]]:
    try:
        raw = subprocess.run([ffmpeg, "-hide_banner", "-f", "dshow", "-list_options", "true", "-i", f"video={ref}"],
                             capture_output=True, timeout=15, creationflags=_NO_WINDOW).stderr
    except Exception:
        return []
    return parse_modes(raw.decode("utf-8", "replace"))


def pick_mode(modes: list[dict[str, Any]], max_h: int) -> dict[str, Any] | None:
    """Bestes Format bis zur Höhe max_h: flüssig (≥ 24 fps) vor Breitbild (16:9 wie die Bühne) vor groß,
    MJPEG vor unkomprimiert (weniger USB-Last)."""
    usable = [m for m in modes if m["codec"] in ("", "mjpeg") and m["w"] >= 320]
    within = [m for m in usable if m["h"] <= max_h] or usable
    if not within:
        return None
    wide = lambda m: abs(m["w"] / m["h"] - 16 / 9) < 0.05  # noqa: E731
    best = max(within, key=lambda m: (m["fps"] >= 24, wide(m), m["h"], m["w"], m["codec"] == "mjpeg", m["fps"]))
    fps = 30 if best["fps"] >= 30 else 25 if best["fps"] >= 25 else int(best["fps"])
    # liefert die Kamera nur größer als gewünscht: auf die gewünschte Höhe verkleinern (out_h)
    return {**best, "fps": fps, "out_h": min(best["h"], max_h)}


def mode_text(m: dict[str, Any]) -> str:
    out_h = int(m.get("out_h") or m["h"])
    size = f"{m['w']}×{m['h']}" + (f" → {round(m['w'] * out_h / m['h'] / 2) * 2}×{out_h}" if out_h < m["h"] else "")
    return f"{size} · {m['fps']} fps · {'MJPEG' if m['codec'] == 'mjpeg' else 'unkomprimiert'}"


# ───────── H.264-Encoder ─────────
def _encoders(kbps: int, gop: int) -> list[tuple[str, list[str]]]:
    b = f"{kbps}k"
    return [
        ("NVIDIA", ["-c:v", "h264_nvenc", "-preset", "p2", "-tune", "ll", "-rc", "cbr", "-b:v", b, "-maxrate", b,
                    "-bufsize", b, "-g", str(gop), "-bf", "0", "-pix_fmt", "yuv420p"]),
        ("Intel", ["-c:v", "h264_qsv", "-preset", "veryfast", "-b:v", b, "-maxrate", b, "-g", str(gop), "-bf", "0",
                   "-pix_fmt", "nv12"]),
        ("AMD", ["-c:v", "h264_amf", "-usage", "lowlatency", "-quality", "speed", "-rc", "cbr", "-b:v", b,
                 "-g", str(gop), "-bf", "0", "-pix_fmt", "nv12"]),
        ("Prozessor", ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-b:v", b, "-maxrate", b,
                       "-bufsize", f"{kbps * 2}k", "-g", str(gop), "-bf", "0", "-pix_fmt", "yuv420p"]),
    ]


_enc_lock = threading.Lock()
_enc_cache: dict[str, tuple[str, str]] = {}


def pick_encoder(ffmpeg: str) -> str:
    """Name des ersten Encoders, der auf diesem Laptop wirklich läuft (Probelauf mit Testbild); zwischengespeichert."""
    return encoder_info(ffmpeg)[0]


def encoder_info(ffmpeg: str) -> tuple[str, str]:
    """(Encoder, Hinweis): Hinweis, wenn eine vorhandene Grafikkarte nur am Treiber scheitert."""
    with _enc_lock:
        if ffmpeg in _enc_cache:
            return _enc_cache[ffmpeg]
        name, hint = "Prozessor", ""
        for n, args in _encoders(3000, 60):
            if n == "Prozessor":
                break
            try:
                r = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                                    "testsrc2=size=1280x720:rate=30", "-frames:v", "15", *args, "-f", "null", "-"],
                                   capture_output=True, timeout=20, creationflags=_NO_WINDOW)
                if r.returncode == 0:
                    name = n
                    break
                err = r.stderr.decode("utf-8", "replace")
                m = re.search(r"minimum required Nvidia driver for nvenc is ([\d.]+)", err)
                if m and not hint:
                    hint = (f"NVIDIA-Grafiktreiber zu alt für die Umwandlung auf der Grafikkarte (nötig ab {m.group(1)}). "
                            "Treiber aktualisieren entlastet den Prozessor.")
            except Exception:
                continue
        _enc_cache[ffmpeg] = (name, hint)
        return name, hint


def _q(s: str) -> str:
    # MediaMTX zerlegt runOnInit wie eine Shell: Backslash verdoppeln, Anführungszeichen entfernen
    return s.replace("\\", "\\\\").replace('"', "")


def usb_source_cmd(ffmpeg: str, ref: str, mode: dict[str, Any], audio: str = "", encoder: str = "Prozessor") -> str:
    """USB-Kamera (+ optional Mikrofon) → H.264 ohne B-Frames (+ Opus mono 48 kHz) → MediaMTX."""
    h, fps = int(mode["h"]), int(mode["fps"])
    out_h = int(mode.get("out_h") or h)
    kbps = BITRATE[1080] if out_h >= 1080 else BITRATE[720] if out_h >= 720 else BITRATE[0]
    enc = dict(_encoders(kbps, fps))[encoder]  # Schlüsselbild jede Sekunde: Zuschauer über den Tunnel steigen schneller ein
    fmt = ["-vcodec", "mjpeg"] if mode.get("codec") == "mjpeg" else (["-pixel_format", mode["pix"]] if mode.get("pix") else [])
    src = f"video={_q(ref)}" + (f":audio={_q(audio)}" if audio else "")
    parts = [
        '"' + ffmpeg.replace("\\", "/") + '"', "-hide_banner", "-loglevel", "error",
        "-f", "dshow", "-rtbufsize", "64M", *fmt, "-video_size", f"{mode['w']}x{h}", "-framerate", str(fps),
        *(["-audio_buffer_size", "40"] if audio else []), "-i", f'"{src}"',
        *(["-vf", f"scale=-2:{out_h}"] if out_h < h else []),
        *enc,
        *(["-c:a", "libopus", "-b:a", "64k", "-ac", "1", "-ar", "48000", "-application", "lowdelay"] if audio else ["-an"]),
        "-f", "rtsp", "-rtsp_transport", "tcp", "rtsp://127.0.0.1:$RTSP_PORT/$MTX_PATH",
    ]
    return " ".join(parts)


# ───────── Wer belegt die Kamera? ─────────
#: bekannte Programme → verständlicher Name (Windows meldet Paket- bzw. Programmnamen)
_APP_NAMES = {
    "msteams": "Microsoft Teams", "ms-teams": "Microsoft Teams", "teams": "Microsoft Teams",
    "microsoft.windowscamera": "die Windows-Kamera-App", "windowscamera": "die Windows-Kamera-App",
    "zoom": "Zoom", "obs64": "OBS", "obs32": "OBS", "chrome": "Google Chrome", "msedge": "Microsoft Edge",
    "firefox": "Firefox", "skype": "Skype", "microsoft.skypeapp": "Skype", "webex": "Webex", "ciscocollabhost": "Webex",
    "discord": "Discord", "logitune": "Logi Tune", "lghub": "Logitech G HUB",
}
_users_cache: tuple[float, list[str]] = (0.0, [])


def _app_name(key: str) -> str:
    """Registry-Schlüssel → Programmname: „MSTeams_8wekyb3d8bbwe“ bzw. „C:#Program Files#Zoom#bin#Zoom.exe“."""
    raw = key.split("#")[-1] if "#" in key else key.split("_")[0]
    raw = re.sub(r"\.exe$", "", raw, flags=re.I)
    return _APP_NAMES.get(raw.lower(), raw)


def camera_users() -> list[str]:
    """Programme, die gerade eine Kamera verwenden – laut Windows (dieselbe Liste wie die Kamera-Anzeige in der
    Taskleiste). Kurz zwischengespeichert; außerhalb von Windows leer."""
    global _users_cache
    if sys.platform != "win32":
        return []
    if time.time() - _users_cache[0] < 3:
        return _users_cache[1]
    import winreg
    base = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\webcam"
    names: list[str] = []

    def scan(path: str) -> None:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as k:
                i = 0
                while True:
                    try:
                        sub = winreg.EnumKey(k, i)
                    except OSError:
                        break
                    i += 1
                    if sub == "NonPackaged":
                        continue
                    try:
                        with winreg.OpenKey(k, sub) as sk:
                            start = winreg.QueryValueEx(sk, "LastUsedTimeStart")[0]
                            stop = winreg.QueryValueEx(sk, "LastUsedTimeStop")[0]
                    except OSError:
                        continue
                    name = _app_name(sub)
                    # Stop = 0: läuft gerade; das eigene ffmpeg zählt nicht
                    if start and not stop and "ffmpeg" not in sub.lower() and name not in names:
                        names.append(name)
        except OSError:
            pass

    scan(base)
    scan(base + "\\NonPackaged")
    _users_cache = (time.time(), names)
    return names
