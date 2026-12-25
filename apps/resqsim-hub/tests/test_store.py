"""Ablage des Hubs: Kameraliste (cameras.py), Aufnahmen und Szenen (recorder.py), Export-Hilfen und Freigabe-Links."""
from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from resqsim_hub import recorder as recmod
from resqsim_hub.cameras import MAX_CAMERAS, MAX_MICS, Camera, CameraStore, strip_credentials, with_credentials
from resqsim_hub.exporter import _grid, _slug
from resqsim_hub.recorder import Recorder, Session, Track
from resqsim_hub.tunnel import share_links


async def _nothing() -> None:
    return None


class TestCredentials(unittest.TestCase):
    def test_insert_and_strip(self) -> None:
        uri = "rtsp://192.168.0.80:554/stream1"
        full = with_credentials(uri, "admin", "p@ss:1")
        self.assertEqual(full, "rtsp://admin:p%40ss%3A1@192.168.0.80:554/stream1")
        self.assertEqual(strip_credentials(full), uri)
        self.assertEqual(with_credentials(full, "other", "x"), full)   # vorhandene Zugangsdaten bleiben
        self.assertEqual(with_credentials(uri, "", "x"), uri)
        self.assertEqual(strip_credentials(uri), uri)
        self.assertEqual(strip_credentials(""), "")


class TestCameraStore(unittest.TestCase):
    def test_ids_limits_order_and_persistence(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "cameras.json"
            st = CameraStore(path)
            for _ in range(MAX_CAMERAS):
                st.upsert(Camera(id=st.free_id(), name="K", kind="rtsp"))
            self.assertEqual([c.id for c in st.cameras], [f"cam{i}" for i in range(1, MAX_CAMERAS + 1)])
            with self.assertRaises(ValueError):
                st.free_id()
            with self.assertRaises(ValueError):
                st.upsert(Camera(id="cam99", kind="rtsp"))
            # Mikrofone zählen getrennt
            st.upsert(Camera(id=st.free_id(mic=True), kind="mic"))
            self.assertEqual(st.free_id(mic=True), "mic2")
            self.assertEqual(MAX_MICS, 4)
            # Ändern ersetzt an gleicher Stelle, Entfernen gibt die Kennung frei
            st.upsert(Camera(id="cam2", name="Bett", kind="rtsp"))
            self.assertEqual(st.cameras[1].name, "Bett")
            st.remove("cam3")
            self.assertEqual(st.free_id(), "cam3")
            st.reorder(["mic1", "cam5"])
            self.assertEqual([c.id for c in st.cameras][:2], ["mic1", "cam5"])
            # Neu laden: gleiche Liste
            self.assertEqual([c.id for c in CameraStore(path).cameras], [c.id for c in st.cameras])


class TestRecorderStore(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.rec = Recorder(Path(self.tmp.name), None, 8554, _nothing)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _session(self, sid: str, started_ms: int, **kw) -> Session:
        s = Session(id=sid, title=f"Übung {sid}", started_ms=started_ms, stopped_ms=started_ms + 600_000, state="ready",
                    tracks=[Track(id="monitor", name="Monitor", path="monitor")], **kw)
        self.rec.save(s)
        return s

    def test_roundtrip_list_and_unsafe_ids(self) -> None:
        self._session("rec1", 1_000_000)
        self._session("rec2", 2_000_000)
        s = self.rec.load("rec1")
        self.assertEqual((s.title, s.tracks[0].id, s.state), ("Übung rec1", "monitor", "ready"))
        self.assertEqual([x["id"] for x in self.rec.list()], ["rec2", "rec1"])      # neueste zuerst
        self.assertEqual(self.rec.list()[0]["duration_s"], 600.0)
        with self.assertRaises(KeyError):
            self.rec.load("gibtsnicht")
        for bad in ("../data", "a/b", ""):
            with self.assertRaises(ValueError, msg=bad):
                self.rec.dir(bad)
        self.rec.delete("rec1")
        self.assertEqual([x["id"] for x in self.rec.list()], ["rec2"])

    def test_scenes(self) -> None:
        self._session("rec1", 1_000_000)
        a = self.rec.add_scene("rec1", "  Reanimation  ", 12.345, 70)
        b = self.rec.add_scene("rec1", "", -5, 3)
        self.assertEqual((a.title, a.start_s, a.end_s), ("Reanimation", 12.35, 70.0))
        self.assertEqual((b.title, b.start_s), ("Szene 2", 0.0))              # Name ergänzt, Start nicht negativ
        with self.assertRaises(ValueError):
            self.rec.add_scene("rec1", "zu kurz", 10, 10.5)
        # unendlich/NaN (JSON „Infinity“ oder Text „inf“) würde session.json für den Browser unlesbar machen
        for bad in (("0", "inf"), (float("nan"), 20), (0, float("inf")), ("x", 5)):
            with self.assertRaises(ValueError, msg=bad):
                self.rec.add_scene("rec1", "kaputt", *bad)
        self.rec.update_scene("rec1", a.id, {"title": "ROSC", "end_s": 90})
        self.rec.order_scenes("rec1", [b.id, a.id])
        s = self.rec.load("rec1")
        self.assertEqual([(x.title, x.end_s) for x in s.scenes], [("Szene 2", 3.0), ("ROSC", 90.0)])
        with self.assertRaises(KeyError):
            self.rec.update_scene("rec1", "fehlt", {"title": "x"})
        self.rec.delete_scene("rec1", b.id)
        self.assertEqual([x.id for x in self.rec.load("rec1").scenes], [a.id])

    def test_device_events_become_markers(self) -> None:
        """Ereignisse vom Monitor während der Aufnahme: einmal je Ereignis, nichts vor dem Beginn, Unbrauchbares übergangen."""
        s = self._session("rec1", 1_000_000)
        s.state = "recording"
        self.rec.current = s
        ev = {"type": "defi.shock", "text": "Schock 200 J", "at": 1_010_000, "level": "therapy"}
        self.rec.ingest_snapshot({"events": [ev, "kaputt", {"at": "bald"}, {"at": None, "text": "ohne Zeit"},
                                             {"type": "x", "text": "vorher", "at": 900_000}]})
        self.rec.ingest_snapshot({"events": [{**ev, "at": 1_010_400}]})       # derselbe Schock, Zeit neu berechnet
        self.rec.ingest_snapshot({"events": None})
        self.rec.ingest_snapshot({"events": "kaputt"})
        marks = self.rec.load("rec1").markers
        self.assertEqual([(m.label, m.t, m.kind, m.level, m.icon) for m in marks],
                         [("Schock 200 J", 1_010_000, "device", "therapy", "shock")])
        s.state = "ready"
        self.rec.ingest_snapshot({"events": [{**ev, "text": "danach", "at": 1_020_000}]})
        self.assertEqual(len(self.rec.load("rec1").markers), 1)               # nur während der Aufnahme

    def test_only_key_events_become_markers(self) -> None:
        """Nicht jede Bedienung ins Video: Energie, Laden, Alarme bleiben im Protokoll; Schock, Analyse … mit Symbol."""
        s = self._session("rec1", 1_000_000)
        s.state = "recording"
        self.rec.current = s
        evs = [("defi.energy", "Energie gewählt: 200 J"), ("defi.charge", "Laden 200 J"), ("alarm.raise", "Alarm: HF"),
               ("aed.result", "Analyse: Schock empfohlen"), ("device.event", "Ereignis: Adrenalin"), ("rekg.start", "12-Kanal-EKG aufgezeichnet")]
        self.rec.ingest_snapshot({"events": [{"type": t, "text": x, "at": 1_010_000 + i * 5000} for i, (t, x) in enumerate(evs)]})
        self.assertEqual([m.icon for m in self.rec.load("rec1").markers], ["analysis", "event", "ecg12"])

    def test_device_clock_mapping(self) -> None:
        """Gerätezeit (Simulationsuhr des Monitors) ↔ Hub-Uhr: Marker und Szenen landen an der richtigen Stelle im Video."""
        s = self._session("rec1", 1_000_000)
        s.state = "recording"
        self.rec.current = s
        with mock.patch.object(recmod, "NOW_MS", return_value=1_005_000):
            # Gerät geht 3 s nach: zeigt 1 002 000, wenn der Hub 1 005 000 zeigt
            self.rec.ingest_snapshot({"now": 1_002_000, "events": [{"type": "defi.shock", "text": "Schock 1: 200 J", "at": 1_001_000}]})
        with mock.patch.object(recmod, "NOW_MS", return_value=1_060_000):
            self.rec.ingest_snapshot({"now": 1_057_100})                          # 100 ms Schwankung: kein neuer Stützpunkt
        with mock.patch.object(recmod, "NOW_MS", return_value=1_100_000):
            self.rec.ingest_snapshot({"now": 1_095_000, "events": []})          # Gerät hing kurz: jetzt 5 s nach
            self.rec.ingest_snapshot({"now": "kaputt"})
        s = self.rec.load("rec1")
        self.assertEqual(s.clock, [[1_002_000, 1_005_000], [1_095_000, 1_100_000]])
        self.assertEqual(s.markers[0].t, 1_004_000)                             # Schock: 4 s nach Aufnahmebeginn
        self.assertEqual((s.dev_to_hub(900_000), s.dev_to_hub(1_050_000), s.dev_to_hub(1_096_000)), (903_000, 1_053_000, 1_101_000))
        self.assertEqual(s.dev_to_s(1_095_000), 100.0)
        with self.assertRaises(ValueError):
            s.dev_to_s(None)
        # Marker des Instruktors in Gerätezeit
        m = asyncio.run(self.rec.add_marker(None, "Nachbesprechen", "improve", dev_t=1_050_000))
        self.assertEqual(m.t, 1_053_000)
        # ohne Stützpunkte (ältere Aufnahme): gleiche Uhr
        self.assertEqual(self._session("rec2", 2_000_000).dev_to_hub(2_000_500), 2_000_500)

    def test_scene_keys_are_idempotent(self) -> None:
        """Vorschläge aus dem Debriefing erneut speichern: dieselbe Szene wird aktualisiert, nicht verdoppelt."""
        self._session("rec1", 1_000_000)
        a = self.rec.add_scene("rec1", "Nicht gesehen: Pads", 10, 40, key="open:Phase 2", tone="neg")
        b = self.rec.add_scene("rec1", "Nicht gesehen: Pads, HLW", 12, 45, key="open:Phase 2", tone="neg")
        c = self.rec.add_scene("rec1", "Schock 1", 50, 70, tone="unsinn")
        s = self.rec.load("rec1")
        self.assertEqual(a.id, b.id)
        self.assertEqual([(x.title, x.start_s, x.end_s, x.tone) for x in s.scenes],
                         [("Nicht gesehen: Pads, HLW", 12.0, 45.0, "neg"), ("Schock 1", 50.0, 70.0, "")])
        self.assertNotEqual(c.id, a.id)

    def test_stop_kills_hanging_ffmpeg(self) -> None:
        """ffmpeg reagiert nicht auf „q“: nach der Wartezeit hart beenden – die Aufnahme muss trotzdem fertig werden.
        (Unter Python 3.10 ist asyncio.TimeoutError nicht TimeoutError: die Aufnahme blieb für immer „finalizing“.)"""
        s = self._session("rec1", 1_000_000)
        s.state, s.stopped_ms = "recording", None
        self.rec.current = s

        class Hang:
            returncode = None
            stdin = None
            killed = False

            async def wait(self) -> int:
                if not self.killed:
                    await asyncio.sleep(3600)
                return -9

            def kill(self) -> None:
                self.killed = True

        proc = Hang()
        self.rec._procs = {"monitor": recmod._Proc(proc, s.tracks[0].parts[0] if s.tracks[0].parts else recmod.Part("m.mp4"), Path("m"))}
        done: list[str] = []

        async def run() -> None:
            async def fin(x: Session) -> None:
                done.append(x.id)
            async def timeout(aw, _t):  # wie asyncio.wait_for bei Zeitüberschreitung
                aw.close()
                raise asyncio.TimeoutError
            with mock.patch.object(recmod.asyncio, "wait_for", side_effect=timeout), \
                    mock.patch.object(self.rec, "_finalize", side_effect=fin):
                await self.rec.stop()
                await asyncio.sleep(0)
        asyncio.run(run())
        self.assertTrue(proc.killed)
        self.assertEqual(done, ["rec1"])
        self.assertEqual(self.rec.load("rec1").state, "finalizing")

    def test_expired_keeps_library(self) -> None:
        now = recmod.NOW_MS()
        self._session("alt1", now - 10 * 86400_000)
        self._session("vorzeige", now - 10 * 86400_000, library=True)
        self._session("neu1", now - 86400_000)
        self.assertEqual([s.id for s in self.rec.expired(7)], ["alt1"])
        self.assertEqual(self.rec.expired(0), [])                             # 0 = nie löschen


class TestHelpers(unittest.TestCase):
    def test_export_names_and_grid(self) -> None:
        self.assertEqual(_slug("Übung: Kammerflimmern – Gruppe 2"), "Uebung-Kammerflimmern-Gruppe-2")
        self.assertEqual(_slug("???"), "export")
        self.assertEqual([_grid(n) for n in (1, 2, 4, 5, 6)], [(1, 1), (2, 1), (2, 2), (3, 2), (3, 2)])

    def test_share_links(self) -> None:
        tok = {"admin": "A", "instructor": "I", "monitor": "M"}
        self.assertEqual(share_links("https://x.trycloudflare.com", "KEY", tok), {
            "audience": "https://x.trycloudflare.com/audience.html?key=KEY",
            "center": "https://x.trycloudflare.com/?t=A",
            "instructor": "https://x.trycloudflare.com/instructor.html?t=I",
            "monitor": "https://x.trycloudflare.com/monitor?t=M",
            "observer": "https://x.trycloudflare.com/observer.html?key=KEY",
        })
        self.assertEqual(share_links("http://192.168.0.23:8000", None, tok)["audience"], "http://192.168.0.23:8000/audience.html")


if __name__ == "__main__":
    unittest.main()
