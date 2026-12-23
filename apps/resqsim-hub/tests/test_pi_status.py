"""State of the Raspberry Pi: status service on the Pi (scripts/pi/pi_status.py) and evaluation in the hub.

Run:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_pi_status -v
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from unittest import mock

from resqsim_hub import pi_status
from resqsim_hub.cameras import Camera
from resqsim_hub.context import HubContext
from resqsim_hub.pi_status import START_S, PiMonitor, classify, clean
from resqsim_hub.settings import load_settings

_spec = importlib.util.spec_from_file_location("pi_side", Path(__file__).parents[3] / "scripts" / "pi" / "pi_status.py")
assert _spec and _spec.loader
pi_side = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pi_side)

CARDS = """ 0 [Headphones     ]: bcm2835_headpho - bcm2835 Headphones
                      bcm2835 Headphones
 1 [Device         ]: USB-Audio - USB PnP Sound Device
                      C-Media Electronics Inc. USB PnP Sound Device at usb-0000:01:00.0-1.2, full speed
"""
PCM = """00-00: bcm2835 Headphones : bcm2835 Headphones : playback 8
01-00: USB Audio : USB Audio : playback 1 : capture 1
"""


def st(**kw: Any) -> dict[str, Any]:
    s = clean({"version": 1, "uptime_s": 900, "booting": False, "service": "active", "mic_connected": True, **kw})
    assert s
    return s


class TestPiSide(unittest.TestCase):
    def test_devices(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            (p / "cards").write_text(CARDS)
            (p / "pcm").write_text(PCM)
            sub = p / "card1" / "pcm0c" / "sub0"
            sub.mkdir(parents=True)
            (sub / "status").write_text("state: RUNNING\nowner_pid   : 812\n")
            devs = pi_side.devices(p)
        self.assertEqual([(x["name"], x["kind"], x["active"]) for x in devs],
                         [("bcm2835 Headphones", "playback", False), ("USB PnP Sound Device", "capture", True),
                          ("USB PnP Sound Device", "playback", False)])
        self.assertIs(pi_side.connected("plughw:CARD=Device,DEV=0", "capture", devs), True)
        self.assertIs(pi_side.connected("hw:1,0", "capture", devs), True)
        self.assertIs(pi_side.connected("plughw:CARD=Headphones,DEV=0", "capture", devs), False)
        self.assertIsNone(pi_side.connected("", "capture", devs))
        self.assertEqual(pi_side.devices(Path("does-not-exist")), [])

    def test_wired_addresses(self) -> None:
        def link(name: str, ip: str, scope: str = "global") -> dict[str, Any]:
            return {"ifname": name, "addr_info": [{"local": ip, "scope": scope}]}
        links = json.dumps([link("lo", "127.0.0.1", "host"), link("eth0", "192.168.0.144"), link("wlan0", "192.168.0.145")])
        with tempfile.TemporaryDirectory() as d, mock.patch.object(pi_side, "run", return_value=links):
            (Path(d) / "wlan0" / "wireless").mkdir(parents=True)
            self.assertEqual(pi_side.wired_ips(Path(d)), ["192.168.0.144"])
        with mock.patch.object(pi_side, "run", return_value="kaputt"):
            self.assertEqual(pi_side.wired_ips(), [])

    def test_http_roundtrip_to_hub(self) -> None:
        srv = pi_side.ThreadingHTTPServer(("127.0.0.1", 0), pi_side.Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        port = srv.server_address[1]
        try:
            with mock.patch.object(pi_side, "run", return_value="active"), mock.patch.object(pi_status, "STATUS_PORT", port):
                s = asyncio.run(PiMonitor().fetch("127.0.0.1"))
            assert s
            self.assertEqual((s["service"], s["devices"]), ("active", []))
            with self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/etc/passwd")
            self.assertEqual(e.exception.code, 404)
            e.exception.close()
            with mock.patch.object(pi_side, "PRIVATE", []), self.assertRaises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/status")
            self.assertEqual(e.exception.code, 403)
            e.exception.close()
        finally:
            srv.shutdown()
            srv.server_close()


class TestClassify(unittest.TestCase):
    def test_without_status_service(self) -> None:
        self.assertEqual(classify(None, False, False, True, 0), "off")
        self.assertEqual(classify(None, False, True, True, 5), "starting")
        self.assertEqual(classify(None, False, True, True, START_S), "stuck")
        self.assertEqual(classify(None, True, True, True, 0), "no_sound")
        self.assertEqual(classify(None, True, True, False, 0), "ready")

    def test_with_status_service(self) -> None:
        self.assertEqual(classify(st(), True, True, False, 0), "ready")
        self.assertEqual(classify(st(uptime_s=20, service="inactive"), False, True, True, 5), "starting")
        self.assertEqual(classify(st(service="failed"), False, True, True, 5), "stuck")
        self.assertEqual(classify(st(service="activating"), False, True, True, 5), "starting")
        self.assertEqual(classify(st(service="activating"), False, True, True, START_S), "stuck")   # restart loop
        self.assertEqual(classify(st(mic_connected=False), True, True, True, 0), "no_mic")
        self.assertEqual(classify(st(), True, True, True, 0), "no_sound")
        self.assertEqual(classify(st(mic_connected=False), True, True, False, 0), "ready")          # speaker only

    def test_answer_is_not_trusted(self) -> None:
        self.assertIsNone(clean([]))
        self.assertIsNone(clean({"service": "active"}))
        s = clean({"version": 1, "uptime_s": "x", "devices": [1, {"kind": "x"}, {"kind": "capture", "name": "n" * 500}], "extra": 1})
        assert s
        self.assertEqual((s["uptime_s"], len(s["devices"]), len(s["devices"][0]["name"])), (None, 1, 80))
        self.assertNotIn("extra", s)


class TestMonitor(unittest.TestCase):
    def test_single_lost_answer_keeps_state(self) -> None:
        now = [0.0]
        m = PiMonitor(clock=lambda: now[0])

        def step(port: bool, ping: float | None) -> list[tuple[str, str]]:
            with mock.patch.object(m, "fetch", mock.AsyncMock(return_value=None)), \
                    mock.patch.object(pi_status, "_port_open", mock.AsyncMock(return_value=port)), \
                    mock.patch.object(pi_status, "ping_rtt", mock.AsyncMock(return_value=ping)):
                return asyncio.run(m.run_once({"10.0.0.5": False}))

        self.assertEqual(step(False, None), [("10.0.0.5", "off")])
        self.assertEqual(step(False, 3.0), [("10.0.0.5", "starting")])
        self.assertEqual(step(True, 3.0), [("10.0.0.5", "ready")])
        self.assertEqual(step(False, 3.0), [])
        self.assertEqual(step(False, 3.0), [("10.0.0.5", "starting")])
        now[0] = START_S + 1
        self.assertEqual(step(False, 3.0), [("10.0.0.5", "stuck")])
        asyncio.run(m.run_once({}))
        self.assertEqual(m.list(), [])

    def test_two_addresses_of_one_pi_are_one_entry(self) -> None:
        # Cause: mic set up over the cable address, speaker over the WLAN address – the center showed two Pis
        m = PiMonitor()
        cable, wlan = "10.0.0.4", "10.0.0.5"

        def step(answers: dict[str, dict[str, Any] | None]) -> list[tuple[str, str]]:
            with mock.patch.object(m, "fetch", mock.AsyncMock(side_effect=lambda h: answers[h])), \
                    mock.patch.object(pi_status, "_port_open", mock.AsyncMock(side_effect=lambda h, *_: answers[h] is not None)), \
                    mock.patch.object(pi_status, "ping_rtt", mock.AsyncMock(return_value=None)):
                return asyncio.run(m.run_once({cable: True, wlan: False}))

        same = st(id="a1", mic_connected=False)
        self.assertEqual(step({cable: same, wlan: same}), [(cable, "no_mic")])
        self.assertEqual([p["hosts"] for p in m.list()], [[cable, wlan]])
        for _ in range(2):
            step({cable: None, wlan: same})
        self.assertEqual([p["state"] for p in m.list()], ["ready"])   # reachable over WLAN: the Pi is not off
        for _ in range(2):
            step({cable: None, wlan: None})
        self.assertEqual([p["state"] for p in m.list()], ["off"])
        step({cable: st(id="a1"), wlan: st(id="b2")})
        self.assertEqual(len(m.list()), 2)

    def test_hosts_from_mics_and_speaker(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            ctx = HubContext(load_settings(), Path(d))
            for i, url in enumerate(("rtsp://10.0.0.5:8554/mic1", "rtsp://10.0.0.9:554/audio", ""), 1):
                ctx.store.upsert(Camera(id=f"mic{i}", kind="mic", rtsp_live=url))
            ctx.talkback.set("rtsp://10.0.0.6:8554/vog")
            self.assertEqual(ctx.pi_hosts(), {"10.0.0.5": True, "10.0.0.6": False})   # no Pi: encoder on another port
            ctx.hub.status["streams"] = {"mic1": {"ready": True}}
            self.assertEqual(ctx.pi_hosts()["10.0.0.5"], False)
            json.dumps(ctx.system_info(False)["pis"])
            self.assertEqual(ctx.system_info(False)["talkback"]["target"], "rtsp://10.0.0.6:8554/vog")


if __name__ == "__main__":
    unittest.main()
