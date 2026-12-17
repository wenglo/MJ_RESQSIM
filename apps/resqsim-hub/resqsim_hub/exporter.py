"""Export (M4): Szene oder ganze Aufnahme als eine MP4-Datei.

- Kachelbild: alle gewählten Spuren in einem 1920×1080-Video (Raster wie auf der Bühne), oben eine Titelzeile.
  Einzelne Spur: dieselbe Pipeline mit nur einer Kachel.
- Ton aus einer gewählten Spur (Standard: Monitor), sonst ohne Ton.
- Lücken (Spur hat in dem Abschnitt kein Bild) bleiben schwarz; jede Spur wird zeitlich korrekt versetzt.
- Wird neu kodiert (H.264/AAC, überall abspielbar). Läuft im Hintergrund; Fortschritt aus ffmpeg -progress.
- Ablage: data/recordings/<id>/exports/<name>.mp4
"""
from __future__ import annotations

import asyncio
import re
import secrets
import subprocess
import tempfile
import time
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from .recorder import Recorder, Session
from .tasks import spawn

W, H, HEADER = 1920, 1080, 64
FONT_CANDIDATES = ["C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/arial.ttf",
                   "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf"]


@dataclass
class ExportJob:
    id: str
    rec: str
    title: str
    file: str                 # Dateiname in exports/
    start_s: float
    end_s: float
    state: str = "running"    # running | done | error
    progress: float = 0.0     # 0..1
    error: str = ""
    created: float = 0.0


def _slug(s: str) -> str:
    s = s.replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("Ä", "Ae").replace("Ö", "Oe").replace("Ü", "Ue").replace("ß", "ss")
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-")[:50] or "export"


def _ff_path(p: str) -> str:
    """Pfad für ffmpeg-Filteroptionen (Doppelpunkt und Backslash maskieren)."""
    return p.replace("\\", "/").replace(":", "\\:")


def _grid(n: int) -> tuple[int, int]:
    cols = 1 if n <= 1 else 2 if n <= 4 else 3
    return cols, max(1, -(-n // cols))


class Exporter:
    def __init__(self, recorder: Recorder, ffmpeg: str | None, on_change: Callable[[], Awaitable[None]]) -> None:
        self.rec = recorder
        self.ffmpeg = ffmpeg
        self.on_change = on_change
        self.jobs: dict[str, ExportJob] = {}
        self._procs: dict[str, asyncio.subprocess.Process] = {}
        self.font = next((f for f in FONT_CANDIDATES if Path(f).exists()), None)

    def exports_dir(self, sid: str) -> Path:
        d = self.rec.dir(sid) / "exports"
        d.mkdir(parents=True, exist_ok=True)
        return d

    def list_files(self, sid: str) -> list[dict[str, Any]]:
        d = self.rec.dir(sid) / "exports"
        if not d.exists():
            return []
        running = {j.file for j in self.jobs.values() if j.rec == sid and j.state == "running"}
        return [{"file": f.name, "size_mb": round(f.stat().st_size / 1e6, 1), "created": f.stat().st_mtime}
                for f in sorted(d.glob("*.mp4"), key=lambda f: f.stat().st_mtime, reverse=True) if f.name not in running]

    def job_list(self, sid: str | None = None) -> list[dict[str, Any]]:
        return [asdict(j) for j in self.jobs.values() if sid is None or j.rec == sid]

    # ───────── Auftrag ─────────
    def start(self, sid: str, scene_id: str | None, tracks: list[str] | None, audio: list[str] | None) -> ExportJob:
        s = self.rec.load(sid)          # zuerst: unbekannte Aufnahme → 404, auch ohne ffmpeg
        if not self.ffmpeg:
            raise RuntimeError("ffmpeg nicht gefunden.")
        if s.state != "ready":
            raise RuntimeError("Die Aufnahme ist noch nicht fertiggestellt.")
        if scene_id:
            sc = next((x for x in s.scenes if x.id == scene_id), None)
            if not sc:
                raise KeyError(scene_id)
            a, b, label = sc.start_s, sc.end_s, sc.title
        else:
            a, b, label = 0.0, (s.stopped_ms - s.started_ms) / 1000, "Gesamte Aufnahme"
        sel = [t for t in s.tracks if not t.audio_only and (not tracks or t.id in tracks)]
        if not sel:
            raise ValueError("Keine Bildspur gewählt.")
        # Standard: Monitor + alle Mikrofone; eine Auswahl kommt vom Client: nur Spuren dieser Aufnahme
        wanted = audio
        audio = [t.id for t in s.tracks if ((t.id == "monitor" or t.audio_only) if wanted is None else t.id in wanted)]
        name = f"{_slug(s.title)}_{_slug(label)}_{'kacheln' if len(sel) > 1 else _slug(sel[0].name)}_{secrets.token_hex(2)}.mp4"
        job = ExportJob(id=secrets.token_hex(4), rec=sid, title=f"{s.title} – {label}", file=name, start_s=a, end_s=b,
                        created=time.time())
        self.jobs[job.id] = job
        spawn(self._run(job, s, sel, audio, label))
        return job

    def _take(self, s: Session, track_id: str, a: float, b: float) -> tuple[Path, float, float, float] | None:
        """Teil einer Spur mit der größten Überdeckung von [a, b]: (Datei, Start in der Datei, Versatz, Länge)."""
        t = next((x for x in s.tracks if x.id == track_id), None)
        if t is None:
            return None
        best = None
        for p in t.parts:
            if p.start_ms is None:
                continue
            o = (p.start_ms - s.started_ms) / 1000
            d = p.duration_s or (b - o)
            lo, hi = max(a, o), min(b, o + d)
            if hi - lo > 0.2 and (best is None or hi - lo > best[3]):
                best = (self.rec.dir(s.id) / p.file, lo - o, lo - a, hi - lo)
        return best

    def _build(self, s: Session, sel: list, audio: list[str], a: float, b: float, header: str, tmp: Path) -> list[str]:
        dur = round(b - a, 3)
        cols, rows = _grid(len(sel))
        cw, ch = W // cols, (H - HEADER) // rows
        inputs: list[str] = []
        filters = [f"color=c=0x0d0f11:s={W}x{H}:r=25:d={dur}[base]"]
        last = "base"
        audio_in: list[tuple[int, float]] = []
        idx = 0
        for i, t in enumerate(sel):
            take = self._take(s, t.id, a, b)
            if not take:
                continue
            f, ss, delay, length = take
            inputs += ["-ss", f"{ss:.3f}", "-t", f"{length:.3f}", "-i", str(f)]
            x, y = (i % cols) * cw, HEADER + (i // cols) * ch
            filters.append(f"[{idx}:v]scale={cw - 8}:{ch - 8}:force_original_aspect_ratio=decrease,"
                           f"pad={cw - 8}:{ch - 8}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=25,"
                           f"setpts=PTS-STARTPTS+{delay:.3f}/TB[v{idx}]")
            filters.append(f"[{last}][v{idx}]overlay=x={x + 4}:y={y + 4}:eof_action=pass[o{idx}]")
            last = f"o{idx}"
            if self.font:  # Spurname in die Kachel
                name_file = tmp / f"name{idx}.txt"
                name_file.write_text(t.name, encoding="utf-8")
                filters.append(f"[{last}]drawtext=fontfile='{_ff_path(self.font)}':textfile='{_ff_path(str(name_file))}':"
                               f"x={x + 14}:y={y + 12}:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=6[n{idx}]")
                last = f"n{idx}"
            if t.id in audio:
                audio_in.append((idx, delay))
            idx += 1
        if idx == 0:
            raise RuntimeError("Keine der gewählten Spuren hat in diesem Abschnitt Bild.")
        # Tonquellen ohne Bildkachel (Mikrofone, abgewählte Kameras) als zusätzliche Eingänge
        for tid in audio:
            if any(t.id == tid for t in sel):
                continue
            take = self._take(s, tid, a, b)
            if take:
                f, ss, delay, length = take
                inputs += ["-ss", f"{ss:.3f}", "-t", f"{length:.3f}", "-i", str(f)]
                audio_in.append((idx, delay))
                idx += 1
        if self.font:
            title_file = tmp / "title.txt"
            title_file.write_text(header, encoding="utf-8")
            filters.append(f"[{last}]drawtext=fontfile='{_ff_path(self.font)}':textfile='{_ff_path(str(title_file))}':"
                           f"x=24:y=(({HEADER}-th)/2):fontsize=34:fontcolor=white[vt]")
            last = "vt"
        filters.append(f"[{last}]format=yuv420p[vout]")
        maps = ["-map", "[vout]"]
        if audio_in:
            labels = []
            for k, (ai, adelay) in enumerate(audio_in):
                ms = int(adelay * 1000)
                filters.append(f"[{ai}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=mono,"
                               f"adelay={ms}|{ms},apad,atrim=0:{dur}[a{k}]")
                labels.append(f"[a{k}]")
            if len(labels) == 1:
                filters.append(f"{labels[0]}anull[aout]")
            else:  # mischen ohne Lautstärkeverlust je Quelle
                filters.append(f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0:duration=longest,alimiter=limit=0.95[aout]")
            maps += ["-map", "[aout]"]
        return [*inputs, "-filter_complex", ";".join(filters), *maps, "-t", f"{dur}"]

    async def _has_audio(self, f: Path) -> bool:
        ffprobe = self.rec.ffprobe
        if not ffprobe or not Path(ffprobe).exists():
            return False
        p = await asyncio.create_subprocess_exec(ffprobe, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                                                 "-of", "csv=p=0", str(f), stdout=asyncio.subprocess.PIPE,
                                                 stderr=asyncio.subprocess.DEVNULL, creationflags=_flags())
        out, _ = await p.communicate()
        return bool(out.strip())

    async def _run(self, job: ExportJob, s: Session, sel: list, audio: list[str], label: str) -> None:
        out = self.exports_dir(s.id) / job.file
        try:
            # nur Tonquellen verwenden, deren Datei im Abschnitt auch Ton hat
            ok = []
            for tid in audio:
                take = self._take(s, tid, job.start_s, job.end_s)
                if take and await self._has_audio(take[0]):
                    ok.append(tid)
            audio = ok
            header = f"{s.title}  ·  {label}  ·  {time.strftime('%d.%m.%Y %H:%M', time.localtime(s.started_ms / 1000))}"
            with tempfile.TemporaryDirectory() as td:
                args = self._build(s, sel, audio, job.start_s, job.end_s, header, Path(td))
                cmd = [self.ffmpeg, "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y", *args,
                       "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k",
                       "-movflags", "+faststart", str(out)]
                proc = await asyncio.create_subprocess_exec(*cmd, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                                            creationflags=_flags())
                self._procs[job.id] = proc
                err_tail = b""

                async def read_err() -> None:
                    nonlocal err_tail
                    assert proc.stderr
                    async for raw in proc.stderr:
                        err_tail = (err_tail + raw)[-800:]

                err_task = asyncio.create_task(read_err())
                total = max(0.1, job.end_s - job.start_s)
                last_push = 0.0
                assert proc.stdout
                async for raw in proc.stdout:
                    m = re.match(rb"out_time_us=(\d+)", raw.strip())
                    if m:
                        job.progress = min(0.99, int(m.group(1)) / 1e6 / total)
                        if time.time() - last_push > 1:
                            last_push = time.time()
                            await self.on_change()
                rc = await proc.wait()
                await err_task
            if rc != 0:
                raise RuntimeError(err_tail.decode("utf-8", "replace").strip()[-400:] or f"ffmpeg Fehler {rc}")
            job.state, job.progress = "done", 1.0
        except Exception as e:
            job.state, job.error = "error", str(e)
            out.unlink(missing_ok=True)
            print(f"[export] {job.title}: {e}")
        finally:
            self._procs.pop(job.id, None)
            await self.on_change()

    async def cancel(self, job_id: str) -> None:
        p = self._procs.get(job_id)
        if p and p.returncode is None:
            p.kill()


def _flags() -> int:
    return subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
