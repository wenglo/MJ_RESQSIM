"""Aufnahme (M2): alle Quellen zeitgleich, dazu Marker auf einer gemeinsamen Zeitleiste.

- Je Quelle ein ffmpeg-Prozess, der den Stream von MediaMTX liest (Kameras: Hauptstream, Monitor: Spiegelbild).
  Video wird nur kopiert (keine Qualitätsverluste, kaum CPU), Ton nach AAC (G.711/Opus passen nicht in MP4).
- Während der Aufnahme fragmentiertes MP4 (*.part.mp4) – bleibt bei Absturz lesbar.
  Nach dem Stopp: Umschreiben zu normalem MP4 mit Index vorn (faststart) → im Browser sofort spulbar.
- Bricht ein Stream ab, startet die Spur neu in einer weiteren Datei („Teil“); jeder Teil kennt seine Startzeit.
- Zeitbasis: Unix-Zeit in ms. Startzeit eines Teils = Zeitpunkt, an dem ffmpeg die ersten Daten geschrieben hat,
  minus bereits geschriebene Dauer (aus -progress) → Spuren liegen auf ±0,2 s übereinander.
- Marker: „device“ (wichtige Aktionen am Monitor, automatisch: Schock, Analyse … – siehe KEY_EVENTS) und „manual“ (Instruktor).
- Gerätezeit: Ereignisse und Instruktor-Marker tragen die Uhr des Geräts (Simulationsuhr des Monitors, kann gegen die
  Hub-Uhr versetzt sein oder nachgehen). Session.clock hält Stützpunkte [Gerätezeit, Hub-Zeit] → dev_to_hub().
- Ablage: data/recordings/<id>/session.json + <spur>-<n>.mp4
"""
from __future__ import annotations

import asyncio
import json
import math
import re
import secrets
import shutil
import subprocess
import time
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from .tasks import spawn

NOW_MS = lambda: int(time.time() * 1000)  # noqa: E731
# Geräteereignisse, die in der Aufnahme zu Markern werden (mit Symbol) – alles Übrige bleibt im Protokoll, damit die
# Zeitleiste des Videos nicht überläuft. Gleiche Liste wie keyEvent() in packages/web-shared/src/control.ts.
KEY_EVENTS = {"defi.shock": "shock", "aed.result": "analysis", "pacer.mode": "pacer", "rekg.start": "ecg12", "device.event": "event"}
# neuer Stützpunkt der Uhrzuordnung, wenn sich der Versatz Gerät ↔ Hub um mehr als so viele ms geändert hat
CLOCK_STEP_MS = 300
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{4,64}$")
SAFE_FILE = re.compile(r"^[A-Za-z0-9_-]+\.mp4$")


@dataclass
class Part:
    file: str
    start_ms: int | None = None     # Unix-Zeit des ersten Bildes
    duration_s: float | None = None


@dataclass
class Track:
    id: str                          # monitor, cam1 …
    name: str
    path: str                        # MediaMTX-Pfad, aus dem aufgenommen wird
    parts: list[Part] = field(default_factory=list)
    audio_only: bool = False         # Mikrofon: nur Ton


@dataclass
class Marker:
    id: str
    t: int                           # Unix-Zeit in ms
    label: str
    kind: str = "manual"             # manual | device
    level: str = "info"              # info | therapy | alarm | good | improve | question
    icon: str = ""                   # device: shock | analysis | pacer | ecg12 | event (KEY_EVENTS)


@dataclass
class Scene:
    id: str
    title: str
    start_s: float                   # Sekunden ab Aufnahmebeginn
    end_s: float
    key: str = ""                    # Herkunft eines Vorschlags (Instruktor-Debriefing): dieselbe Szene nicht doppelt
    tone: str = ""                   # neg | pos | dev


@dataclass
class Session:
    id: str
    title: str
    started_ms: int
    stopped_ms: int | None = None
    state: str = "recording"         # recording | finalizing | ready
    tracks: list[Track] = field(default_factory=list)
    markers: list[Marker] = field(default_factory=list)
    scenes: list[Scene] = field(default_factory=list)
    library: bool = False            # Vorzeige-Szenario: nie automatisch löschen
    description: str = ""
    clock: list[list[int]] = field(default_factory=list)  # Stützpunkte [Gerätezeit ms, Hub-Zeit ms], aufsteigend

    def dev_to_hub(self, dev_ms: int) -> int:
        """Gerätezeit → Hub-Zeit (ms): Versatz des letzten Stützpunkts davor (ohne Stützpunkt: gleiche Uhr)."""
        off = self.clock[0][0] - self.clock[0][1] if self.clock else 0
        for d, hb in self.clock:
            if d > dev_ms:
                break
            off = d - hb
        return int(dev_ms - off)

    def dev_to_s(self, dev_ms: Any) -> float:
        """Gerätezeit → Sekunden ab Aufnahmebeginn"""
        try:
            v = float(dev_ms)
        except (TypeError, ValueError):
            v = math.nan
        if not math.isfinite(v):
            raise ValueError("Zeitpunkt: Zahl erwartet.")
        return (self.dev_to_hub(int(v)) - self.started_ms) / 1000

    @staticmethod
    def from_json(d: dict[str, Any]) -> Session:
        s = Session(**{k: v for k, v in d.items() if k not in ("tracks", "markers", "scenes")})
        s.scenes = [Scene(**x) for x in d.get("scenes", [])]
        s.tracks = [Track(**{**t, "parts": [Part(**p) for p in t.get("parts", [])]}) for t in d.get("tracks", [])]
        s.markers = [Marker(**m) for m in d.get("markers", [])]
        return s

    def summary(self) -> dict[str, Any]:
        end = self.stopped_ms or NOW_MS()
        return {"id": self.id, "title": self.title, "started_ms": self.started_ms, "stopped_ms": self.stopped_ms,
                "state": self.state, "duration_s": round((end - self.started_ms) / 1000, 1),
                "tracks": [t.name for t in self.tracks], "markers": len(self.markers), "scenes": len(self.scenes),
                "library": self.library, "description": self.description}


class _Proc:
    """Ein laufender ffmpeg-Aufnahmeprozess für einen Teil einer Spur."""

    def __init__(self, proc: asyncio.subprocess.Process, part: Part, file: Path) -> None:
        self.proc = proc
        self.part = part
        self.file = file
        self.reader: asyncio.Task | None = None
        self.err_reader: asyncio.Task | None = None
        self.err_tail = b""


class Recorder:
    def __init__(self, root: Path, ffmpeg: str | None, rtsp_port: int,
                 on_change: Callable[[], Awaitable[None]]) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self.ffmpeg = ffmpeg
        self.ffprobe = str(Path(ffmpeg).with_name("ffprobe.exe" if ffmpeg.lower().endswith(".exe") else "ffprobe")) if ffmpeg else None
        self.rtsp_port = rtsp_port
        self.on_change = on_change
        self.current: Session | None = None
        self._procs: dict[str, _Proc] = {}
        self._stopping = False
        self._supervisor: asyncio.Task | None = None
        self._seen_events: dict[tuple[str, str], list[int]] = {}

    # ───────── Ablage ─────────
    def dir(self, sid: str) -> Path:
        if not SAFE_ID.match(sid):
            raise ValueError("ungültige Aufnahme-ID")
        return self.root / sid

    def save(self, s: Session) -> None:
        d = self.dir(s.id)
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / "session.json.tmp"
        tmp.write_text(json.dumps(asdict(s), indent=1, ensure_ascii=False), encoding="utf-8")
        tmp.replace(d / "session.json")

    def load(self, sid: str) -> Session:
        if self.current and self.current.id == sid:
            return self.current
        f = self.dir(sid) / "session.json"
        if not f.exists():
            raise KeyError(sid)
        return Session.from_json(json.loads(f.read_text(encoding="utf-8")))

    def list(self) -> list[dict[str, Any]]:
        out = []
        for f in self.root.glob("*/session.json"):
            try:
                out.append(self.load(f.parent.name).summary())
            except Exception:
                continue
        return sorted(out, key=lambda s: s["started_ms"], reverse=True)

    def delete(self, sid: str) -> None:
        if self.current and self.current.id == sid:
            raise ValueError("Laufende Aufnahme zuerst stoppen.")
        shutil.rmtree(self.dir(sid), ignore_errors=True)

    def size_mb(self, sid: str) -> float:
        return round(sum(f.stat().st_size for f in self.dir(sid).rglob("*") if f.is_file()) / 1e6, 1)

    def expired(self, days: int) -> list[Session]:
        """Aufnahmen älter als `days` Tage (ohne Bibliothek, ohne laufende)."""
        if days <= 0:
            return []
        limit = NOW_MS() - days * 86400_000
        out = []
        for f in self.root.glob("*/session.json"):
            try:
                s = self.load(f.parent.name)
            except Exception:
                continue
            if s.state == "ready" and not s.library and s.started_ms < limit:
                out.append(s)
        return out

    def disk(self) -> dict[str, float]:
        u = shutil.disk_usage(self.root)
        return {"free_gb": round(u.free / 1e9, 1), "total_gb": round(u.total / 1e9, 1)}

    # ───────── Aufnahme ─────────
    @property
    def active(self) -> bool:
        return self.current is not None and self.current.state == "recording"

    async def start(self, title: str, sources: list[tuple]) -> Session:
        """sources: (spur-id, anzeigename, MediaMTX-Pfad[, nur_ton])"""
        if not self.ffmpeg:
            raise RuntimeError("ffmpeg nicht gefunden – Aufnahme nicht möglich.")
        if self.active:
            raise RuntimeError("Es läuft bereits eine Aufnahme.")
        if not sources:
            raise RuntimeError("Keine Quelle live – Kamera, Mikrofon oder Monitor-Spiegel muss verbunden sein.")
        now = NOW_MS()
        sid = datetime.now().strftime("%Y%m%d-%H%M%S") + "-" + secrets.token_hex(2)
        s = Session(id=sid, title=title.strip()[:80] or datetime.now().strftime("Szenario %d.%m.%Y %H:%M"), started_ms=now)
        s.tracks = [Track(id=src[0], name=src[1], path=src[2], audio_only=bool(src[3]) if len(src) > 3 else False) for src in sources]
        self.current = s
        self._stopping = False
        self._seen_events.clear()
        self.save(s)
        for t in s.tracks:
            await self._start_part(t)
        self._supervisor = asyncio.create_task(self._supervise())
        await self.on_change()
        return s

    async def _start_part(self, t: Track) -> None:
        assert self.current
        n = len(t.parts) + 1
        name = f"{t.id}-{n}"
        part = Part(file=f"{name}.mp4")
        t.parts.append(part)
        file = self.dir(self.current.id) / f"{name}.part.mp4"
        cmd = [
            self.ffmpeg, "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
            "-rtsp_transport", "tcp", "-i", f"rtsp://127.0.0.1:{self.rtsp_port}/{t.path}",
            *(["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k", "-frag_duration", "1000000"] if t.audio_only else
              ["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", "-c:a", "aac", "-b:a", "96k"]),
            "-f", "mp4", "-movflags", "+frag_keyframe+empty_moov+default_base_moof", str(file),
        ]
        flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
        proc = await asyncio.create_subprocess_exec(*cmd, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                                                    stderr=asyncio.subprocess.PIPE, creationflags=flags)
        p = _Proc(proc, part, file)
        p.reader = asyncio.create_task(self._read_progress(p))
        p.err_reader = asyncio.create_task(self._read_err(p))
        self._procs[t.id] = p

    async def _read_progress(self, p: _Proc) -> None:
        assert p.proc.stdout
        async for raw in p.proc.stdout:
            if p.part.start_ms is not None:
                continue
            m = re.match(rb"out_time_us=(\d+)", raw.strip())
            if m and int(m.group(1)) > 0:
                p.part.start_ms = NOW_MS() - int(m.group(1)) // 1000
                if self.current:
                    self.save(self.current)
                await self.on_change()

    @staticmethod
    async def _read_err(p: _Proc) -> None:
        """stderr laufend leeren (sonst blockiert ffmpeg bei vollem Puffer); Ende für die Fehlermeldung behalten."""
        assert p.proc.stderr
        async for raw in p.proc.stderr:
            p.err_tail = (p.err_tail + raw)[-600:]

    async def _supervise(self) -> None:
        """Abgebrochene Spuren neu starten (neuer Teil)."""
        while self.active and not self._stopping:
            await asyncio.sleep(2)
            for t in self.current.tracks if self.current else []:
                p = self._procs.get(t.id)
                if p and p.proc.returncode is not None and not self._stopping:
                    err = p.err_tail.decode("utf-8", "replace")[-300:]
                    print(f"[aufnahme] {t.name}: Stream unterbrochen ({err.strip() or p.proc.returncode}) – neuer Teil")
                    if p.part.start_ms is None:  # nie Daten bekommen → leeren Teil verwerfen
                        t.parts.remove(p.part)
                        p.file.unlink(missing_ok=True)
                        await asyncio.sleep(3)
                    await self._start_part(t)

    async def stop(self) -> Session:
        s = self.current
        if not s or s.state != "recording":
            raise RuntimeError("Keine laufende Aufnahme.")
        self._stopping = True
        s.stopped_ms = NOW_MS()
        s.state = "finalizing"
        procs = list(self._procs.values())
        self._procs.clear()
        for p in procs:  # ffmpeg sauber beenden ('q'), sonst hart
            if p.proc.returncode is None and p.proc.stdin:
                try:
                    p.proc.stdin.write(b"q")
                    await p.proc.stdin.drain()
                except Exception:
                    pass
        for p in procs:
            try:
                await asyncio.wait_for(p.proc.wait(), 8)
            except asyncio.TimeoutError:  # unter Python 3.10 nicht dasselbe wie TimeoutError
                p.proc.kill()
        self.save(s)
        await self.on_change()
        spawn(self._finalize(s))
        return s

    async def _finalize(self, s: Session) -> None:
        d = self.dir(s.id)
        for t in s.tracks:
            for part in list(t.parts):
                src = d / part.file.replace(".mp4", ".part.mp4")
                dst = d / part.file
                if src.exists():
                    ok = await self._run([self.ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(src),
                                          "-c", "copy", "-movflags", "+faststart", str(dst)])
                    if ok and dst.exists() and dst.stat().st_size > 0:
                        src.unlink(missing_ok=True)
                    else:  # fragmentiertes MP4 ist auch abspielbar
                        src.replace(dst)
                if not dst.exists() or dst.stat().st_size < 1024:
                    t.parts.remove(part)
                    dst.unlink(missing_ok=True)
                    continue
                part.duration_s = await self._duration(dst)
        s.tracks = [t for t in s.tracks if t.parts]
        # Ende = Ende der längsten Spur (wichtig nach Absturz, da ist stopped_ms nur geschätzt)
        ends = [p.start_ms + int(p.duration_s * 1000) for t in s.tracks for p in t.parts
                if p.start_ms is not None and p.duration_s is not None]
        if ends:
            s.stopped_ms = max(s.stopped_ms or 0, max(ends))
        s.state = "ready"
        self.save(s)
        if self.current is s:
            self.current = None
        await self.on_change()

    async def _run(self, cmd: list[str]) -> bool:
        flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
        p = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
                                                 creationflags=flags)
        return await p.wait() == 0

    async def _duration(self, f: Path) -> float | None:
        if not self.ffprobe or not Path(self.ffprobe).exists():
            return None
        flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
        p = await asyncio.create_subprocess_exec(self.ffprobe, "-v", "error", "-show_entries", "format=duration",
                                                 "-of", "default=nw=1:nk=1", str(f), stdout=asyncio.subprocess.PIPE,
                                                 stderr=asyncio.subprocess.DEVNULL, creationflags=flags)
        out, _ = await p.communicate()
        try:
            return round(float(out.decode().strip()), 2)
        except ValueError:
            return None

    async def recover(self) -> None:
        """Beim Start: Aufnahmen, die durch Absturz/Beenden nicht abgeschlossen wurden, fertigstellen."""
        for f in self.root.glob("*/session.json"):
            try:
                s = self.load(f.parent.name)
            except Exception:
                continue
            if s.state != "ready":
                s.stopped_ms = s.stopped_ms or int(f.stat().st_mtime * 1000)
                s.state = "finalizing"
                self.save(s)
                await self._finalize(s)

    # ───────── Marker ─────────
    async def add_marker(self, sid: str | None, label: str, level: str = "info", t: int | None = None,
                         dev_t: int | None = None) -> Marker:
        """t: Hub-Zeit, dev_t: Gerätezeit (Instruktor) – ohne beides jetzt"""
        s = self.current if sid is None else self.load(sid)
        if s is None or (sid is None and not self.active):
            raise RuntimeError("Keine laufende Aufnahme.")
        at = s.dev_to_hub(int(dev_t)) if dev_t is not None else int(t if t is not None else NOW_MS())
        m = Marker(id=secrets.token_hex(4), t=at, label=label.strip()[:120] or "Marker",
                   kind="manual", level=level if level in ("info", "good", "improve", "question", "alarm", "therapy") else "info")
        s.markers.append(m)
        s.markers.sort(key=lambda x: x.t)
        self.save(s)
        await self.on_change()
        return m

    async def delete_marker(self, sid: str, mid: str) -> None:
        s = self.load(sid)
        s.markers = [m for m in s.markers if m.id != mid]
        self.save(s)
        await self.on_change()

    # ───────── Szenen ─────────
    @staticmethod
    def _scene_range(start: Any, end: Any) -> tuple[float, float]:
        fa, fb = float(start), float(end)
        if not (math.isfinite(fa) and math.isfinite(fb)):  # sonst „Infinity“/„NaN“ in session.json (kein gültiges JSON)
            raise ValueError("Start und Ende: Sekunden als Zahl.")
        a, b = round(max(0.0, fa), 2), round(max(0.0, fb), 2)
        if b - a < 1:
            raise ValueError("Eine Szene muss mindestens 1 s lang sein (Ende nach dem Start).")
        return a, b

    def add_scene(self, sid: str, title: str, start: Any, end: Any, key: str = "", tone: str = "") -> Scene:
        """Mit key (Vorschlag aus dem Debriefing): gibt es die Szene schon, wird sie aktualisiert statt verdoppelt."""
        s = self.load(sid)
        a, b = self._scene_range(start, end)
        key, tone = str(key)[:120], tone if tone in ("neg", "pos", "dev") else ""
        old = next((x for x in s.scenes if key and x.key == key), None)
        if old:
            old.title, old.start_s, old.end_s, old.tone = title.strip()[:80] or old.title, a, b, tone
            self.save(s)
            return old
        sc = Scene(id=secrets.token_hex(4), title=title.strip()[:80] or f"Szene {len(s.scenes) + 1}", start_s=a, end_s=b,
                   key=key, tone=tone)
        s.scenes.append(sc)
        self.save(s)
        return sc

    def update_scene(self, sid: str, scid: str, patch: dict[str, Any]) -> Scene:
        s = self.load(sid)
        sc = next((x for x in s.scenes if x.id == scid), None)
        if not sc:
            raise KeyError(scid)
        if "title" in patch:
            sc.title = str(patch["title"]).strip()[:80] or sc.title
        if "start_s" in patch or "end_s" in patch:
            sc.start_s, sc.end_s = self._scene_range(patch.get("start_s", sc.start_s), patch.get("end_s", sc.end_s))
        self.save(s)
        return sc

    def delete_scene(self, sid: str, scid: str) -> None:
        s = self.load(sid)
        s.scenes = [x for x in s.scenes if x.id != scid]
        self.save(s)

    def order_scenes(self, sid: str, ids: list[str]) -> None:
        s = self.load(sid)
        pos = {x: i for i, x in enumerate(ids)}
        s.scenes.sort(key=lambda x: pos.get(x.id, 999))
        self.save(s)

    def ingest_snapshot(self, snap: dict[str, Any]) -> None:
        """Ereignisse vom Monitor während der Aufnahme als Marker übernehmen."""
        s = self.current
        if not s or not self.active:
            return
        added = self._note_clock(s, snap.get("now"))
        events = snap.get("events")
        # ein unbrauchbares Ereignis darf die Verbindung zum Gerät nicht abbrechen (Fehler im Relay-Empfang)
        for e in events if isinstance(events, list) else []:
            if not isinstance(e, dict):
                continue
            try:
                at = int(e.get("at") or 0)
            except (TypeError, ValueError, OverflowError):
                continue
            # „at“ rechnet das Gerät bei jedem Snapshot neu aus (±ms) → gleiche Art+Text innerhalb 1,5 s = dasselbe Ereignis
            key = (str(e.get("type")), str(e.get("text")))
            seen = self._seen_events.setdefault(key, [])
            if any(abs(at - x) < 1500 for x in seen):
                continue
            seen.append(at)
            icon = KEY_EVENTS.get(str(e.get("type")))
            if not icon:  # nur wichtige Aktionen – sonst ist das Video mit Markern überladen
                continue
            t = s.dev_to_hub(at)
            if t < s.started_ms - 2000:  # Ereignisse vor Aufnahmebeginn ignorieren
                continue
            s.markers.append(Marker(id=secrets.token_hex(4), t=t, label=str(e.get("text") or e.get("type")),
                                    kind="device", level=str(e.get("level") or "info"), icon=icon))
            added = True
        if added:
            s.markers.sort(key=lambda x: x.t)
            self.save(s)

    @staticmethod
    def _note_clock(s: Session, now: Any) -> bool:
        """Uhrzuordnung aus der Gerätezeit eines Snapshots: neuer Stützpunkt, wenn sich der Versatz geändert hat."""
        if isinstance(now, bool) or not isinstance(now, (int, float)) or not math.isfinite(now):
            return False
        dev, hub = int(now), NOW_MS()
        if s.clock:
            d0, h0 = s.clock[-1]
            if dev <= d0 or abs((dev - hub) - (d0 - h0)) <= CLOCK_STEP_MS:
                return False
        s.clock.append([dev, hub])
        return True

    def status(self) -> dict[str, Any] | None:
        s = self.current
        if not s:
            return None
        return {"id": s.id, "title": s.title, "state": s.state, "started_ms": s.started_ms,
                "tracks": [{"id": t.id, "name": t.name, "ok": bool(t.parts and t.parts[-1].start_ms),
                            "parts": len(t.parts)} for t in s.tracks]}
