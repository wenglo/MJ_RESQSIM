"""Change of network (device_nets.py): notice in the center, search for the speaker, taking over new addresses.

Cause: RESQSIM was connected to another router. The network mic and the speaker for announcements still had addresses of
the old network; nothing said so, and the speaker's address had to be found by trial and error (no search).

Run:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_device_nets -v
"""
from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub import autosetup, pi_status
from resqsim_hub.cameras import Camera
from resqsim_hub.context import HubContext
from resqsim_hub.device_nets import DeviceNets, NetDevice
from resqsim_hub.settings import load_settings
from resqsim_hub.talkback import VOG_PATH

HOME = {"ip": "192.168.1.20", "prefix": 24, "router": "aa:aa:aa:aa:aa:aa", "label": "WLAN „RESQSIM“ (192.168.1.x)"}
PHONE = {"ip": "172.20.10.2", "prefix": 28, "router": "bb:bb:bb:bb:bb:bb", "label": "WLAN „iPhone“ (172.20.10.0/28)"}
#: another router that uses the same addresses as at home
TWIN = {**HOME, "router": "cc:cc:cc:cc:cc:cc", "label": "WLAN „Gasthaus“ (192.168.1.x)"}


def pi(alive: bool | None) -> NetDevice:
    return NetDevice("mic1", "mic", "Funk", "192.168.1.36", alive)


def hit(host: str, path: str) -> dict[str, Any]:
    return {"url": f"rtsp://{host}:8554/{path}", "host": host, "port": 8554, "path": path}


class TestDeviceNets(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.file = Path(self.tmp.name) / "device_nets.json"
        self.nets = DeviceNets(self.file)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_other_addresses(self) -> None:
        self.assertEqual(self.nets.foreign([pi(False)], HOME), [])            # just switched off: right network
        f = self.nets.foreign([pi(False)], PHONE)
        self.assertEqual([(d["id"], d["host"], d["home"]) for d in f], [("mic1", "192.168.1.36", "")])
        self.assertEqual(self.nets.foreign([pi(True)], PHONE), [])            # answers (second adapter): no false alarm
        self.assertEqual(self.nets.foreign([pi(None)], PHONE), [])            # not measured yet
        self.assertEqual(self.nets.foreign([pi(False)], None), [])            # no network at all: has its own hint

    def test_same_addresses_behind_another_router(self) -> None:
        self.nets.learn([pi(True)], HOME)
        again = DeviceNets(self.file)                                         # survives a restart
        self.assertEqual(again.foreign([pi(False)], HOME), [])
        self.assertEqual(again.foreign([pi(False)], TWIN)[0]["home"], HOME["label"])
        self.assertEqual(again.foreign([pi(False)], {**TWIN, "router": None}), [])   # router unknown: no guess

    def test_learns_only_from_answers_and_forgets_removed(self) -> None:
        self.nets.learn([pi(True)], HOME)
        self.nets.learn([pi(False)], PHONE)
        self.assertEqual(self.nets.home["192.168.1.36"]["router"], HOME["router"])
        self.nets.learn([], PHONE)
        self.assertEqual(self.nets.home, {})

    def test_broken_file(self) -> None:
        for text in ("kaputt", "[]", '{"home": {"x": 1}}'):
            self.file.write_text(text, encoding="utf-8")
            self.assertEqual(DeviceNets(self.file).home, {})


class TestSpeakerSearch(unittest.TestCase):
    def test_idle_speaker_is_found_silently(self) -> None:
        """Status codes measured with MediaMTX v1.22.1: 404 = path configured, nobody sending; 400 = unknown path."""
        codes = {("192.168.1.36", "vog"): 404, ("192.168.1.36", "resqsim-probe"): 400,      # Pi with speaker
                 ("192.168.1.37", "vog"): 400, ("192.168.1.37", "resqsim-probe"): 400,      # Pi with --no-speaker
                 ("192.168.1.38", "vog"): 404, ("192.168.1.38", "resqsim-probe"): 404,      # other RTSP server
                 ("192.168.1.39", "vog"): 200, ("192.168.1.39", "resqsim-probe"): 400}      # announcement running

        async def port_open(h: str, p: int, t: float) -> bool:
            return True

        def status(url: str, *_: Any) -> int | None:
            return codes[url.split("/")[2].split(":")[0], url.rsplit("/", 1)[1]]

        with mock.patch.object(autosetup, "_port_open", port_open), mock.patch.object(autosetup, "rtsp_status", status), \
                mock.patch.object(autosetup, "lan_neighbors", return_value=[]):
            res = asyncio.run(autosetup.scan_speakers([f"192.168.1.{n}" for n in (36, 37, 38, 39)]))
        self.assertEqual([d["url"] for d in res], ["rtsp://192.168.1.36:8554/vog", "rtsp://192.168.1.39:8554/vog"])

    def test_new_hosts_only_clear_cases(self) -> None:
        a, b = hit("10.0.0.5", "mic1"), hit("10.0.0.6", "mic1")
        self.assertEqual(autosetup.new_hosts({"old": {"mic1"}}, [a]), {"old": "10.0.0.5"})
        self.assertEqual(autosetup.new_hosts({"old": {"mic1"}}, [a, b]), {})                      # two candidates
        self.assertEqual(autosetup.new_hosts({"old": {"mic1"}}, [a, b], ["10.0.0.6"]), {"old": "10.0.0.5"})
        self.assertEqual(autosetup.new_hosts({"o1": {"mic1"}, "o2": {"mic1"}}, [a]), {})           # which of the two?
        self.assertEqual(autosetup.new_hosts({"old": {"mic1", "vog"}}, [a, b, hit("10.0.0.6", "vog")]), {"old": "10.0.0.6"})


class TestRelocateAudio(unittest.TestCase):
    def setUp(self) -> None:
        self.status: dict[str, Any] = {}   # answers of the status service per address
        self.tmp = tempfile.TemporaryDirectory()
        self.ctx = HubContext(load_settings(), Path(self.tmp.name))
        self.ctx.apply_cameras = mock.AsyncMock()  # type: ignore[method-assign]
        self.mic = Camera(id="mic1", name="Funk", kind="mic", rtsp_live="rtsp://ton:geheim@192.168.1.36:8554/mic1")
        self.ctx.store.upsert(self.mic)
        self.ctx.talkback.set("rtsp://192.168.1.36:8554/vog")
        self.ctx.netmon.link = {"type": "wlan", "gateway": "172.20.10.1", "ip": "172.20.10.2", "prefix": 28}
        self.ctx.netmon.wlan = {"ssid": "iPhone", "band": "5", "signal": 90}
        self.measure(None)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def measure(self, ms: float | None) -> None:
        with mock.patch.object(self.ctx.reach, "measure", mock.AsyncMock(return_value=ms)):
            asyncio.run(self.ctx.reach.run_once(self.ctx.reach_targets()))

    def relocate(self, mics: list, speakers: list) -> dict[str, list[str]]:
        with mock.patch.object(autosetup, "lan_networks", return_value=[("172.20.10.2", 28)]), \
                mock.patch.object(autosetup, "scan_pi_audio", mock.AsyncMock(return_value=(mics, speakers))), \
                mock.patch.object(pi_status, "fetch_status", mock.AsyncMock(side_effect=self.status.get)):
            return asyncio.run(self.ctx.relocate_audio())

    def test_center_gets_one_hint_for_all(self) -> None:
        net = self.ctx.system_info(False)["net"]
        self.assertEqual([d["id"] for d in net["foreign"]], ["mic1", VOG_PATH])
        h = next(h for h in net["hints"] if "Anderes Netz" in h["text"])
        self.assertEqual((h["level"], h["text"]), ("bad", "Anderes Netz als beim Einrichten: Mikrofon „Funk“, Lautsprecher"))
        self.assertIn("iPhone", h["fix"])
        self.assertIn("192.168.1.36", h["fix"])
        self.assertNotIn("geheim", str(net))
        self.measure(2.0)                                                     # answers after all: hint gone
        self.assertEqual(self.ctx.system_info(False)["net"]["foreign"], [])

    def test_moves_mic_and_speaker(self) -> None:
        r = self.relocate([hit("172.20.10.5", "mic1")], [hit("172.20.10.5", "vog")])
        self.assertEqual((len(r["moved"]), r["open"]), (2, []))
        self.assertEqual(self.mic.rtsp_live, "rtsp://ton:geheim@172.20.10.5:8554/mic1")
        self.assertEqual(self.ctx.media.talkback, "rtsp://172.20.10.5:8554/vog")
        self.assertEqual(self.ctx.foreign_devices(), [])

    def test_one_pi_on_cable_and_wlan_is_clear(self) -> None:
        self.status = {h: {"id": "a1", "wired": ["172.20.10.5"]} for h in ("172.20.10.4", "172.20.10.5")}
        r = self.relocate([hit(h, "mic1") for h in self.status], [hit(h, "vog") for h in self.status])
        self.assertEqual((len(r["moved"]), r["open"]), (2, []))
        self.assertEqual(self.ctx.talkback.target, "rtsp://172.20.10.5:8554/vog")

    def test_speaker_found_without_running_mic(self) -> None:
        r = self.relocate([], [hit("172.20.10.5", "vog")])                    # receiver unplugged
        self.assertEqual(r["open"], ["Mikrofon „Funk“"])
        self.assertEqual(self.ctx.talkback.target, "rtsp://172.20.10.5:8554/vog")
        self.assertIn("192.168.1.36", self.mic.rtsp_live)

    def test_nothing_found_changes_nothing(self) -> None:
        r = self.relocate([], [])
        self.assertEqual((r["moved"], len(r["open"])), ([], 2))
        self.ctx.apply_cameras.assert_not_awaited()

    def test_network_too_large(self) -> None:
        with mock.patch.object(autosetup, "lan_networks", return_value=[("10.1.2.3", 16)]), self.assertRaises(LookupError):
            asyncio.run(self.ctx.relocate_audio())


class TestApi(unittest.TestCase):
    def test_discover_marks_current_speaker(self) -> None:
        with tempfile.TemporaryDirectory() as d, mock.patch.object(appmod, "DATA_DIR", Path(d)):
            c = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))
            c.put("/api/talkback", json={"target": "rtsp://192.168.1.36:8554/vog"})
            found = [hit("192.168.1.36", "vog"), hit("192.168.1.40", "vog")]
            with mock.patch.object(autosetup, "lan_networks", return_value=[("192.168.1.20", 24)]), \
                    mock.patch.object(pi_status, "fetch_status", mock.AsyncMock(return_value=None)), \
                    mock.patch.object(autosetup, "scan_speakers", mock.AsyncMock(return_value=found)) as scan:
                r = c.get("/api/speakers/discover")
            self.assertEqual([x["current"] for x in r.json()], [True, False])
            self.assertEqual(scan.call_args.kwargs["known"], ["192.168.1.36"])
            # Cause: one Pi on cable and WLAN was listed twice and looked like speaker and receiver
            with mock.patch.object(autosetup, "lan_networks", return_value=[("192.168.1.20", 24)]), \
                    mock.patch.object(pi_status, "fetch_status", mock.AsyncMock(return_value={"id": "a1", "wired": ["192.168.1.40"]})), \
                    mock.patch.object(autosetup, "scan_speakers", mock.AsyncMock(return_value=found)):
                r = c.get("/api/speakers/discover")
            self.assertEqual([(x["host"], x["link"], x["current"], x["other"]) for x in r.json()],
                             [("192.168.1.40", "cable", False, "192.168.1.36")])
            # receiver and speaker cannot be mixed up by hand either
            r = c.put("/api/talkback", json={"target": "rtsp://192.168.1.36:8554/mic1"})
            self.assertEqual(r.status_code, 400)
            self.assertIn("Mikrofon", r.json()["detail"])
            r = c.post("/api/cameras", json={"kind": "mic", "source": "net", "rtsp_live": "rtsp://192.168.1.36:8554/vog"})
            self.assertEqual(r.status_code, 400)
            self.assertIn("Lautsprecher", r.json()["detail"])
            self.assertEqual(c.post("/api/audio/relocate").json(), {"moved": [], "open": []})


if __name__ == "__main__":
    unittest.main()
