"""Voice of God: the instructor speaks, a speaker in the simulation room plays it.

Path: browser (instructor, push-to-talk) → WHIP → hub MediaMTX, path "vog" → ffmpeg (runOnAvailable, started by MediaMTX
as soon as the browser publishes) → RTSP push, audio copied unchanged (Opus) → MediaMTX on the Raspberry Pi, path "vog" →
ffmpeg → speaker (scripts/pi/setup-audio.sh). The hub's RTSP port only listens on 127.0.0.1, so the hub pushes to the Pi
instead of the Pi pulling from the hub.

The target is set once in the center (data/talkback.json). Without a target there is no "vog" path and the instructor
shows the talk button disabled.

While the button is held, the pages mute the room sound (microphones and cameras in the simulation room): otherwise the
room picks up the speaker, the audience room plays it, the instructor's microphone hears that → feedback. The
instructor reports "talking" (PUT /api/talkback/live) and repeats it while held; the hub keeps it for LIVE_TTL (a page
that vanishes while talking does not keep the room muted) and for RELEASE_GRACE after release (the end of the
announcement is still on its way to the speaker).
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

#: MediaMTX path of the announcement (hub and Pi)
VOG_PATH = "vog"
#: example shown in the center form – the Pi script offers the speaker on …:8554/vog
EXAMPLE = "rtsp://192.168.1.36:8554/vog"


def valid_target(url: str) -> bool:
    """rtsp:// with a host and a valid port (if one is given), e.g. rtsp://192.168.1.36:8554/vog."""
    try:
        p = urlsplit(url.strip())
        p.port  # noqa: B018 - raises ValueError for a broken port
    except ValueError:
        return False
    return p.scheme == "rtsp" and bool(p.hostname) and len(p.path) > 1


def _cmd_path(p: str) -> str:
    # MediaMTX splits run* commands like a shell (backslash = escape) → forward slashes
    return '"' + p.replace("\\", "/") + '"'


def push_cmd(ffmpeg: str, target: str) -> str:
    """MediaMTX runOnAvailable for path "vog": forward the browser's audio to the Pi unchanged (no re-encoding, no
    extra delay). $RTSP_PORT and $MTX_PATH are set by MediaMTX."""
    return (f"{_cmd_path(ffmpeg)} -hide_banner -loglevel error -fflags nobuffer -rtsp_transport tcp "
            f"-i rtsp://127.0.0.1:$RTSP_PORT/$MTX_PATH -map 0:a:0 -c copy "
            f"-f rtsp -rtsp_transport tcp \"{target}\"")


def path_config(ffmpeg: str | None, target: str) -> dict[str, Any] | None:
    """MediaMTX path "vog" – None without target or ffmpeg. The newest browser session wins (overridePublisher), so a
    reloaded instructor page does not lock itself out."""
    if not (ffmpeg and target):
        return None
    return {"source": "publisher", "overridePublisher": True,
            "runOnAvailable": push_cmd(ffmpeg, target), "runOnAvailableRestart": True}


#: "talking" holds this long without a repeat (the instructor repeats it every 2 s while the button is held)
LIVE_TTL = 5.0
#: room sound stays muted this long after release: the announcement reaches the speaker ~0.5 s later (ANNAHME, measured
#: roughly by ear: browser → hub → Pi → speaker)
RELEASE_GRACE = 1.0


class TalkbackStore:
    """Target of the announcements (data/talkback.json) and whether the instructor is talking right now."""

    def __init__(self, path: Path, clock: Any = time.monotonic) -> None:
        self.path = path
        self.target = ""
        self.clock = clock
        #: talking until this time (clock); 0 = not talking
        self.live_until = 0.0
        with contextlib.suppress(OSError, ValueError, AttributeError):
            t = str(json.loads(path.read_text(encoding="utf-8")).get("target") or "")
            self.target = t if valid_target(t) else ""

    def set(self, target: str) -> None:
        """'' = off. Raises ValueError for an invalid address."""
        target = target.strip()
        if target and not valid_target(target):
            raise ValueError(f"Adresse des Lautsprechers, z. B. {EXAMPLE}")
        if re.fullmatch(r"/mic\d+/?", urlsplit(target).path):
            raise ValueError("Das ist die Adresse eines Mikrofons (Funkempfänger) – der Lautsprecher am Pi endet auf …/vog.")
        self.target = target
        self.path.write_text(json.dumps({"target": target}, indent=2), encoding="utf-8")
        if not target:
            self.live_until = 0.0

    @property
    def live(self) -> bool:
        return self.remaining() > 0

    def remaining(self) -> float:
        """Seconds until "talking" ends (≤ 0: not talking)."""
        return self.live_until - self.clock()

    def set_live(self, on: bool) -> None:
        """on: talking (again) for LIVE_TTL – only with a target; off: still RELEASE_GRACE, never longer than before."""
        now = self.clock()
        if on and self.target:
            self.live_until = now + LIVE_TTL
        else:
            self.live_until = min(self.live_until, now + RELEASE_GRACE)

    def public(self) -> dict[str, Any]:
        return {"target": self.target or None, "live": self.live}


#: test announcement: two-tone chime (880 Hz, then 660 Hz), 1.6 s – recognisable in the room, not mistaken for an alarm
_CHIME = "'0.35*sin(2*PI*880*t)*lt(t,0.6)+0.35*sin(2*PI*660*t)*gte(t,0.7)*lt(t,1.5)'"  # quoted: commas inside


_STATUS = re.compile(r"server returned (\d{3})", re.I)


def _hint(err: str) -> str:
    """ffmpeg error → hint for the center (German UI text). Status codes only from "Server returned NNN" – the error
    text also contains memory addresses like 000001c907bee900, so a plain "400" substring match misfires."""
    e = err.lower()
    code = int(m.group(1)) if (m := _STATUS.search(e)) else 0
    if code in (401, 403):
        return "Der Pi lehnt die Durchsage ab – Pfad falsch (…/vog?) oder Skript auf dem Pi neu ausführen."
    if code in (400, 404):  # MediaMTX answers 400 for a path that is not configured
        return "Der Pi kennt den Pfad nicht – Adresse auf …/vog prüfen, Skript auf dem Pi mit Lautsprecher ausführen."
    if any(w in e for w in ("refused", "timed out", "timeout", "unreachable", "no route")):
        return "Pi nicht erreichbar – an und im selben Netz? Adresse prüfen."
    lines = [ln for ln in err.strip().splitlines() if ln.strip()]
    return lines[-1] if lines else "Unbekannter Fehler"


async def send_chime(ffmpeg: str | None, target: str, timeout: float = 10.0) -> tuple[bool, str]:
    """Send the test chime straight to the Pi (center: "Probe-Durchsage"). (ok, message)."""
    if not ffmpeg:
        return False, "ffmpeg fehlt am Laptop."
    if not valid_target(target):
        return False, "Noch keine gültige Adresse eingetragen."
    args = [ffmpeg, "-hide_banner", "-loglevel", "error", "-re", "-f", "lavfi", "-i",
            f"aevalsrc={_CHIME}:s=48000:d=1.8", "-ac", "1", "-c:a", "libopus", "-b:a", "64k",
            "-application", "lowdelay", "-frame_duration", "20", "-f", "rtsp", "-rtsp_transport", "tcp", target]
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.DEVNULL,
                                                    stderr=asyncio.subprocess.PIPE, creationflags=flags)
        _, err = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:  # Python 3.10: not yet the builtin TimeoutError
        with contextlib.suppress(Exception):
            proc.kill()
            await proc.wait()
        return False, "Pi antwortet nicht – an und im selben Netz?"
    except OSError as e:
        return False, str(e)
    if proc.returncode == 0:
        return True, "Probe-Durchsage gesendet – Gong im Simulationsraum hörbar?"
    return False, _hint(err.decode(errors="replace"))
