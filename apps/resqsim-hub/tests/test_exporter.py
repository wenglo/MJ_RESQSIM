"""Export von Aufnahmen (exporter.py): Prüfung des Auftrags, Wahl der Spurteile, ffmpeg-Filtergraph (ohne ffmpeg)."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

from resqsim_hub import exporter as expmod
from resqsim_hub.exporter import Exporter
from resqsim_hub.recorder import Part, Recorder, Scene, Session, Track

T0 = 1_700_000_000_000   # Aufnahmebeginn (Unix-Zeit in ms)


async def _nothing() -> None:
    return None


class TestExporter(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.rec = Recorder(Path(self.tmp.name), None, 8554, _nothing)
        self.ex = Exporter(self.rec, "ffmpeg", _nothing)
        self.ex.font = None          # Filtergraph ohne Schrift (unabhängig vom System)
        self.spawned: list[Any] = []
        p = mock.patch.object(expmod, "spawn", side_effect=self._spawn)
        p.start()
        self.addCleanup(p.stop)

    def _spawn(self, coro: Any) -> None:
        self.spawned.append(coro.cr_frame.f_locals["audio"])   # Tonquellen des Auftrags festhalten
        coro.close()                 # Auftrag nicht ausführen

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _session(self, state: str = "ready") -> Session:
        s = Session(id="rec1", title="Übung A", started_ms=T0, stopped_ms=T0 + 300_000, state=state, tracks=[
            Track(id="monitor", name="Monitor", path="monitor", parts=[Part("monitor_0.mkv", T0, 300.0)]),
            # Kamera mit Unterbrechung: zweiter Teil überdeckt den Abschnitt 100–200 s besser
            Track(id="cam1", name="Bett", path="cam1", parts=[Part("cam1_0.mkv", T0 + 5_000, 100.0), Part("cam1_1.mkv", T0 + 110_000, None),
                                                             Part("cam1_x.mkv", None, None)]),
            Track(id="mic1", name="Mikro", path="mic1", audio_only=True, parts=[Part("mic1_0.mka", T0, 300.0)]),
        ], scenes=[Scene(id="sc1", title="Reanimation", start_s=100.0, end_s=200.0)])
        self.rec.save(s)
        return s

    def test_start_checks(self) -> None:
        self._session(state="recording")
        with self.assertRaises(RuntimeError):
            self.ex.start("rec1", None, None, None)        # noch nicht fertig
        self._session()
        with self.assertRaises(KeyError):
            self.ex.start("rec1", "gibtsnicht", None, None)
        with self.assertRaises(ValueError):
            self.ex.start("rec1", None, ["mic1"], None)    # nur Ton: keine Bildspur
        self.ex.ffmpeg = None
        with self.assertRaises(RuntimeError):
            self.ex.start("rec1", None, None, None)
        with self.assertRaises(KeyError):                  # unbekannte Aufnahme: 404, auch ohne ffmpeg (GitHub-Runner)
            self.ex.start("rec9", None, None, None)
        self.assertEqual(self.spawned, [])

    def test_start_scene_default_audio_and_name(self) -> None:
        self._session()
        job = self.ex.start("rec1", "sc1", None, None)
        self.assertEqual((job.start_s, job.end_s, job.title), (100.0, 200.0, "Übung A – Reanimation"))
        self.assertRegex(job.file, r"^Uebung-A_Reanimation_kacheln_[0-9a-f]{4}\.mp4$")
        self.assertEqual(self.spawned, [["monitor", "mic1"]])      # Standard: Monitor und alle Mikrofone
        self.assertEqual(self.ex.job_list("rec1")[0]["id"], job.id)
        whole = self.ex.start("rec1", None, ["cam1"], None)
        self.assertEqual((whole.start_s, whole.end_s), (0.0, 300.0))
        self.assertIn("_Bett_", whole.file)

    def test_unknown_audio_ids_are_ignored(self) -> None:
        """Tonspuren kommen vom Client: eine unbekannte Kennung darf den Export nicht abbrechen."""
        s = self._session()
        self.assertIsNone(self.ex._take(s, "cam9", 0, 300))
        args = self.ex._build(s, [s.tracks[0]], ["cam9", "mic1"], 0.0, 300.0, "Titel", Path(self.tmp.name))
        fc = args[args.index("-filter_complex") + 1]
        self.assertIn("anull[aout]", fc)                    # nur das Mikrofon
        self.ex.start("rec1", None, None, ["cam9", "mic1"])
        self.assertEqual(self.spawned, [["mic1"]])

    def test_take_prefers_largest_overlap(self) -> None:
        s = self._session()
        d = self.rec.dir("rec1")
        # 100–200 s: Teil 0 (5–105 s) überdeckt 5 s, Teil 1 (ab 110 s, Länge offen) 90 s
        self.assertEqual(self.ex._take(s, "cam1", 100, 200), (d / "cam1_1.mkv", 0.0, 10.0, 90.0))
        # 0–50 s: Teil 0, Versatz 5 s
        self.assertEqual(self.ex._take(s, "cam1", 0, 50), (d / "cam1_0.mkv", 0.0, 5.0, 45.0))
        # 105–110 s: Lücke, nur Ränder unter 0,2 s
        self.assertIsNone(self.ex._take(s, "cam1", 105.1, 109.9))

    def test_build_grid_audio_and_extra_inputs(self) -> None:
        s = self._session()
        args = self.ex._build(s, s.tracks[:2], ["monitor", "mic1"], 100.0, 200.0, "Titel", Path(self.tmp.name))
        inputs = [args[i + 1] for i, a in enumerate(args) if a == "-i"]
        self.assertEqual([Path(x).name for x in inputs], ["monitor_0.mkv", "cam1_1.mkv", "mic1_0.mka"])
        fc = args[args.index("-filter_complex") + 1]
        self.assertIn("[base][v0]overlay=x=4:y=", fc)
        self.assertIn("[o0][v1]overlay=x=964:y=", fc)       # zwei Kacheln nebeneinander
        self.assertIn("setpts=PTS-STARTPTS+10.000/TB[v1]", fc)
        self.assertIn("amix=inputs=2:normalize=0", fc)      # Monitor + Mikrofon gemischt
        self.assertEqual(args[-2:], ["-t", "100.0"])
        self.assertEqual(args.count("-map"), 2)

    def test_build_without_picture_in_section(self) -> None:
        s = self._session()
        with self.assertRaises(RuntimeError):
            self.ex._build(s, [s.tracks[1]], [], 105.1, 109.9, "Titel", Path(self.tmp.name))


if __name__ == "__main__":
    unittest.main()
