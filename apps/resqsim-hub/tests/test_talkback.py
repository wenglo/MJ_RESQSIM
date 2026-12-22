"""Voice of God (talkback.py): announcements from the instructor to a speaker at the Raspberry Pi.

Cause: the instructor had to sit in the simulation room only because there was no way to speak into it. Now the hub
forwards the instructor's voice (path "vog") to the Pi, which plays it on a speaker (scripts/pi/setup-audio.sh).

Run:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_talkback -v
"""
from __future__ import annotations

import asyncio
import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub import talkback
from resqsim_hub.media import MediaServer
from resqsim_hub.names import NameCache
from resqsim_hub.settings import load_settings
from resqsim_hub.talkback import VOG_PATH, TalkbackStore, path_config, valid_target

PI = "rtsp://192.168.1.36:8554/vog"


class TestTarget(unittest.TestCase):
    def test_valid_targets(self) -> None:
        self.assertTrue(valid_target(PI))
        self.assertTrue(valid_target("rtsp://resqsim-av-pi.local:8554/vog"))
        for bad in ("", "192.168.1.36:8554/vog", "rtsp://192.168.1.36::8554/vog", "rtsp://192.168.1.36:8554",
                    "srt://192.168.1.36:9000/vog", "rtsp://192.168.1.36:99999/vog"):
            self.assertFalse(valid_target(bad), bad)

    def test_store_persists_and_rejects_invalid(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "talkback.json"
            s = TalkbackStore(f)
            self.assertEqual(s.public(), {"target": None, "live": False})
            s.set(f" {PI} ")
            self.assertEqual(TalkbackStore(f).target, PI)                     # survives a restart
            with self.assertRaises(ValueError):
                s.set("rtsp://192.168.1.36::8554/vog")
            self.assertEqual(s.target, PI)                                    # unchanged after a bad entry
            s.set("")
            self.assertEqual(TalkbackStore(f).public(), {"target": None, "live": False})
            f.write_text('{"target": "kaputt"}', encoding="utf-8")
            self.assertEqual(TalkbackStore(f).target, "")                     # broken file → off, no crash


class TestMediaConfig(unittest.TestCase):
    def test_path_forwards_to_pi_unchanged(self) -> None:
        cfg = path_config("C:\\ffmpeg\\ffmpeg.exe", PI)
        assert cfg is not None
        self.assertEqual(cfg["source"], "publisher")
        self.assertTrue(cfg["overridePublisher"])                             # reloaded instructor page takes over
        cmd = cfg["runOnAvailable"]
        self.assertTrue(cmd.startswith('"C:/ffmpeg/ffmpeg.exe"'))             # MediaMTX splits like a shell
        self.assertIn("rtsp://127.0.0.1:$RTSP_PORT/$MTX_PATH", cmd)
        self.assertIn("-c copy", cmd)                                         # no re-encoding, no extra delay
        self.assertTrue(cmd.endswith(f'"{PI}"'))
        self.assertIsNone(path_config(None, PI))
        self.assertIsNone(path_config("ffmpeg", ""))

    def test_written_only_with_target_and_with_resolved_name(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            m = MediaServer(load_settings(), Path(d))
            m.write_config([])
            self.assertNotIn(VOG_PATH, m.want_paths)
            if not m.s.ffmpeg:
                self.skipTest("ffmpeg fehlt")
            m.talkback = "rtsp://resqsim-av-pi.local:8554/vog"
            names = NameCache(Path(d) / "names.json")
            names.known["resqsim-av-pi.local"] = "192.168.1.36"
            m.write_config([], names)
            paths = json.loads((Path(d) / "mediamtx.json").read_text(encoding="utf-8"))["paths"]
            self.assertIn('"rtsp://192.168.1.36:8554/vog"', paths[VOG_PATH]["runOnAvailable"])  # IP, not .local name


class TestHint(unittest.TestCase):
    """Messages for the center from real ffmpeg errors (measured against the Pi, 2026-12-22)."""

    def test_status_codes(self) -> None:
        h = talkback._hint
        self.assertIn("lehnt", h("[af#0:0 @ 000001c907bee900] Task finished with error: Server returned 401 Unauthorized"))
        self.assertIn("Pfad", h("[out#0/rtsp @ 000002abb3ad9480] Could not write header: Server returned 400 Bad Request"))
        # memory addresses contain "400" – must not be read as a status code
        self.assertNotIn("Pfad", h("[out#0/rtsp @ 000001c905d99400] Error opening output: Connection refused"))
        self.assertIn("nicht erreichbar", h("[tcp @ 0000] Connection to tcp://192.168.1.36:8555 failed: Connection refused"))
        self.assertEqual(h(""), "Unbekannter Fehler")


class TestApi(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        self.c = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))

    def tearDown(self) -> None:
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def test_set_and_clear_target(self) -> None:
        self.assertEqual(self.c.get("/api/talkback").json(), {"target": None, "live": False})
        r = self.c.put("/api/talkback", json={"target": PI})
        self.assertEqual((r.status_code, r.json()), (200, {"target": PI, "live": False}))
        saved = json.loads((Path(self.tmp.name) / "talkback.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["target"], PI)
        r = self.c.put("/api/talkback", json={"target": "rtsp://192.168.1.36::8554/vog"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("rtsp://", r.json()["detail"])
        self.assertEqual(self.c.put("/api/talkback", json={"target": ""}).json()["target"], None)

    def test_talking_mutes_room_until_released(self) -> None:
        """Feedback: the room mics pick up the speaker, the audience room plays them, the instructor's mic hears that.
        While the button is held the status says live (pages mute the room sound), shortly after release no more."""
        with TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1)) as c, \
                mock.patch.object(talkback, "RELEASE_GRACE", 0.3):
            self.assertFalse(c.put("/api/talkback/live", json={"live": True}).json()["live"])  # no speaker: never live
            c.put("/api/talkback", json={"target": PI})
            self.assertTrue(c.put("/api/talkback/live", json={"live": True}).json()["live"])
            self.assertTrue(c.get("/api/info").json()["talkback"]["live"])                    # broadcast to the pages
            self.assertTrue(c.put("/api/talkback/live", json={"live": False}).json()["live"])  # end still on its way
            deadline = time.monotonic() + 3
            while c.get("/api/info").json()["talkback"]["live"] and time.monotonic() < deadline:
                time.sleep(0.1)
            self.assertFalse(c.get("/api/info").json()["talkback"]["live"])                   # room sound back


    def test_test_announcement_reports_pi_errors(self) -> None:
        self.c.put("/api/talkback", json={"target": PI})
        with mock.patch.object(talkback, "send_chime", mock.AsyncMock(return_value=(True, "ok"))) as send:
            self.assertEqual(self.c.post("/api/talkback/test").status_code, 200)
        self.assertEqual(send.call_args.args[1], PI)
        with mock.patch.object(talkback, "send_chime", mock.AsyncMock(return_value=(False, "Pi nicht erreichbar"))):
            r = self.c.post("/api/talkback/test")
        self.assertEqual((r.status_code, r.json()["detail"]), (502, "Pi nicht erreichbar"))

    def test_chime_without_target(self) -> None:
        ok, msg = asyncio.run(talkback.send_chime("ffmpeg", ""))
        self.assertFalse(ok)
        self.assertIn("Adresse", msg)


class TestLive(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.now = 100.0
        self.s = TalkbackStore(Path(self.tmp.name) / "talkback.json", clock=lambda: self.now)
        self.s.set(PI)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_live_needs_repeats(self) -> None:
        self.s.set_live(True)
        self.now += talkback.LIVE_TTL - 0.1
        self.assertTrue(self.s.live)
        self.s.set_live(True)                       # repeated while held
        self.now += talkback.LIVE_TTL - 0.1
        self.assertTrue(self.s.live)
        self.now += 0.2                             # instructor page gone while talking: not muted for ever
        self.assertFalse(self.s.live)

    def test_release_keeps_short_grace(self) -> None:
        self.s.set_live(True)
        self.s.set_live(False)
        self.now += talkback.RELEASE_GRACE - 0.1
        self.assertTrue(self.s.live)
        self.now += 0.2
        self.assertFalse(self.s.live)
        self.s.set_live(False)                      # a late release does not mute again
        self.assertFalse(self.s.live)

    def test_switching_off_ends_talking(self) -> None:
        self.s.set_live(True)
        self.s.set("")
        self.assertFalse(self.s.live)
        self.s.set_live(True)
        self.assertFalse(self.s.live)


if __name__ == "__main__":
    unittest.main()
