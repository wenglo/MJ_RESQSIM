"""Netz-Mikrofon: Ton-Stream eines anderen Geräts im Netz (Raspberry Pi mit MediaMTX, Audio-over-IP-Encoder) als
Mikrofon – live hörbar, eigene Spur in der Aufnahme wie ein Mikrofon am Laptop.

Anlass: Im Simulationsraum soll ein Raspberry Pi den Funkempfänger aufnehmen und per LAN ins Netz schicken; der Hub
kannte bisher nur Mikrofone direkt am Laptop (DirectShow).

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_netmic -v
"""
from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub import autosetup, pi_status
from resqsim_hub import cameras as camlib
from resqsim_hub import names as nameslib
from resqsim_hub.cameras import Camera
from resqsim_hub.media import MediaServer
from resqsim_hub.settings import load_settings

PI = "rtsp://resqsim-pi.local:8554/mic1"


class TestNetSource(unittest.TestCase):
    def test_adressen(self) -> None:
        for ok in (PI, "srt://192.168.1.30:9000?streamid=read:mic", "udp+mpegts://239.0.0.1:1234", "rtmp://enc/live/a"):
            self.assertTrue(camlib.net_source_ok(ok), ok)
        for bad in ("", "resqsim-pi.local:8554/mic1", "rtsp://", "file:///etc/passwd", "javascript:alert(1)"):
            self.assertFalse(camlib.net_source_ok(bad), bad)

    def test_broken_port_is_rejected(self) -> None:
        """Cause: "rtsp://192.168.1.36::8554/mic1" was saved; MediaMTX then failed with "lookup 192.168.1.36:: no such
        host" and the mic stayed silent without a hint in the form."""
        for bad in ("rtsp://192.168.1.36::8554/mic1", "rtsp://192.168.1.36:99999/mic1", "rtsp://192.168.1.36:85a4/mic1"):
            self.assertFalse(camlib.net_source_ok(bad), bad)
        self.assertTrue(camlib.net_source_ok("rtsp://192.168.1.36:8554/mic1"))

    def test_erreichbarkeit_wird_gemessen(self) -> None:
        self.assertEqual(camlib.rtsp_endpoint(Camera(id="mic1", kind="mic", rtsp_live=PI)), ("resqsim-pi.local", 8554))
        self.assertEqual(camlib.rtsp_endpoint(Camera(id="mic1", kind="mic", rtsp_live="rtmp://enc/live/a")), ("enc", 1935))
        self.assertIsNone(camlib.rtsp_endpoint(Camera(id="mic1", kind="mic", device="Mikrofon (USB)")))
        self.assertIsNone(camlib.rtsp_endpoint(Camera(id="mic1", kind="mic", rtsp_live="srt://enc:9000")))  # UDP

    def test_medienserver_holt_den_ton_ab(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            m = MediaServer(load_settings(), Path(d))
            m.write_config([Camera(id="mic1", kind="mic", rtsp_live=PI),
                            Camera(id="mic2", kind="mic", rtsp_live="srt://enc:9000")])
            paths = json.loads((Path(d) / "mediamtx.json").read_text(encoding="utf-8"))["paths"]
            self.assertEqual(paths["mic1"], {"source": PI, "sourceOnDemand": False, "rtspTransport": "tcp"})
            self.assertEqual(paths["mic2"], {"source": "srt://enc:9000", "sourceOnDemand": False})
            self.assertNotIn("runOnInit", paths["mic1"])                  # kein ffmpeg am Laptop


class TestApi(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        self.c = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))
        self.devs = mock.patch.object(camlib, "list_audio_devices",
                                      return_value=[{"name": "Funk (USB)", "device": "@device_cm_funk"}])
        self.devs.start()
        # Rechnernamen nicht wirklich nachschlagen (Netz, bis zu Sekunden je Name) – Verhalten: tests/test_names.py
        self.names = mock.patch.object(nameslib, "_lookup", return_value=None)
        self.names.start()

    def tearDown(self) -> None:
        self.names.stop()
        self.devs.stop()
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def add(self, **body: object) -> dict:
        r = self.c.post("/api/cameras", json={"kind": "mic", **body})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_search_marks_already_added(self) -> None:
        url1, url2 = "rtsp://192.168.1.36:8554/mic1", "rtsp://192.168.1.36:8554/mic2"
        self.add(source="net", rtsp_live=url1, name="Funk Teamleiter")
        found = [{"url": u, "host": "192.168.1.36", "port": 8554, "path": u[-4:]} for u in (url1, url2)]
        with mock.patch.object(autosetup, "lan_networks", return_value=[("192.168.1.20", 24)]), \
                mock.patch.object(pi_status, "fetch_status", mock.AsyncMock(return_value=None)), \
                mock.patch.object(autosetup, "scan_net_mics", mock.AsyncMock(return_value=found)) as scan:
            r = self.c.get("/api/mics/discover")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual([(d["url"], d["used_by"]) for d in r.json()], [(url1, "Funk Teamleiter"), (url2, "")])
        self.assertNotIn("192.168.1.20", scan.call_args.args[0])          # own address is not scanned

    def test_netz_mikrofon_anlegen(self) -> None:
        m = self.add(source="net", rtsp_live=PI, name="Funk Pi")
        self.assertEqual((m["id"], m["kind"], m["rtsp_live"], m["device"]), ("mic1", "mic", PI, ""))
        self.assertEqual(m["info"]["model"], "Netz · resqsim-pi.local")

    def test_ungueltige_adresse(self) -> None:
        r = self.c.post("/api/cameras", json={"kind": "mic", "source": "net", "rtsp_live": "resqsim-pi:8554/mic1"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("rtsp://", r.json()["detail"])

    def test_aendern_ohne_quelle_bleibt_netz_mikrofon(self) -> None:
        m = self.add(source="net", rtsp_live=PI, name="Funk Pi")
        m2 = self.add(id=m["id"], name="Teamleiter", channel="", device="")  # wie die Kanal-Auswahl der Zeile
        self.assertEqual((m2["name"], m2["rtsp_live"]), ("Teamleiter", PI))

    def test_umstellen_auf_laptop(self) -> None:
        m = self.add(source="net", rtsp_live=PI)
        m2 = self.add(id=m["id"], source="laptop", device="@device_cm_funk", channel="left")
        self.assertEqual((m2["rtsp_live"], m2["device"], m2["channel"]), ("", "@device_cm_funk", "left"))

    def test_zugangsdaten_nicht_im_browser(self) -> None:
        m = self.add(source="net", rtsp_live="rtsp://ton:geheim@resqsim-pi.local:8554/mic1")
        self.assertNotIn("geheim", json.dumps(m))
        saved = json.loads((Path(self.tmp.name) / "cameras.json").read_text(encoding="utf-8"))["cameras"][0]
        self.assertIn("ton:geheim@", saved["rtsp_live"])                  # bleibt im Hub für MediaMTX


class TestNetMicSearch(unittest.TestCase):
    """Cause: the stream URL of the Pi in the simulation room had to be typed in by hand – the center found cameras via
    "Im Netz suchen", but not network mics. Now the hub scans the local network for RTSP port 8554 and asks for the
    paths of the Pi script there (mic1, mic2)."""

    def test_finds_only_live_streams(self) -> None:
        opened = {("192.168.1.36", 8554), ("192.168.1.40", 8554)}
        live = {"rtsp://192.168.1.36:8554/mic1", "rtsp://192.168.1.36:8554/mic2"}  # .40: other RTSP server, no mic* path

        async def port_open(h: str, p: int, t: float) -> bool:
            return (h, p) in opened

        def status(url: str, user: str, pw: str, timeout: float = 4.0) -> int | None:
            return 200 if url in live else 404

        with mock.patch.object(autosetup, "_port_open", port_open), mock.patch.object(autosetup, "rtsp_status", status), \
                mock.patch.object(autosetup, "lan_neighbors", return_value=[]):
            res = asyncio.run(autosetup.scan_net_mics(["192.168.1.36", "192.168.1.40", "192.168.1.41"]))
        self.assertEqual([r["url"] for r in res], sorted(live))
        self.assertEqual((res[0]["host"], res[0]["port"], res[0]["path"]), ("192.168.1.36", 8554, "mic1"))

    def test_retries_when_network_is_busy_after_sweep(self) -> None:
        """Cause: on the laptop's WLAN the Pi (192.168.1.36, mic1 live) was never found – right after the port sweep
        the DESCRIBE timed out (rtsp_status None) and the Pi was dropped; two seconds later it answered in 0.1 s."""
        calls: dict[str, int] = {}

        async def port_open(h: str, p: int, t: float) -> bool:
            return h == "192.168.1.36"

        def status(url: str, user: str, pw: str, timeout: float = 4.0) -> int | None:
            calls[url] = calls.get(url, 0) + 1
            if calls[url] < 3:
                return None                                              # no answer yet: network still busy
            return 200 if url.endswith("mic1") else 400                  # mic2 without --split: MediaMTX says 400

        with mock.patch.object(autosetup, "_port_open", port_open), mock.patch.object(autosetup, "rtsp_status", status), \
                mock.patch.object(autosetup, "SETTLE_PAUSE", 0), mock.patch.object(autosetup, "lan_neighbors", return_value=[]):
            res = asyncio.run(autosetup.scan_net_mics(["192.168.1.36", "192.168.1.37"]))
        self.assertEqual([r["url"] for r in res], ["rtsp://192.168.1.36:8554/mic1"])
        self.assertEqual(calls["rtsp://192.168.1.36:8554/mic2"], 3)        # a real answer (400) is final

    def test_calm_pass_finds_pi_missed_by_sweep(self) -> None:
        """Cause: the live Pi was missed in 2 of 4 searches – on the busy WLAN its port did not answer within the
        sweep's 0.5 s. The calm pass checks ARP neighbours again with a longer timeout."""
        attempts: list[tuple[str, float]] = []

        async def port_open(h: str, p: int, t: float) -> bool:
            attempts.append((h, t))
            return h == "192.168.1.36" and t >= autosetup.CALM_TIMEOUT and len([a for a in attempts if a[0] == h]) >= 3

        def status(url: str, user: str, pw: str, timeout: float = 4.0) -> int | None:
            return 200 if url.endswith("mic1") else 400

        hosts = ["192.168.1.36", "192.168.1.37", "192.168.1.38"]
        with mock.patch.object(autosetup, "_port_open", port_open), mock.patch.object(autosetup, "rtsp_status", status), \
                mock.patch.object(autosetup, "SETTLE_PAUSE", 0), \
                mock.patch.object(autosetup, "lan_neighbors", return_value=["192.168.1.1", "192.168.1.36", "10.9.9.9"]):
            res = asyncio.run(autosetup.scan_net_mics(hosts))
        self.assertEqual([r["url"] for r in res], ["rtsp://192.168.1.36:8554/mic1"])
        calm = {h for h, t in attempts if t == autosetup.CALM_TIMEOUT}
        self.assertEqual(calm, {"192.168.1.36"})       # only neighbours that were swept (not the router .1, not 10.x)

    def test_calm_pass_includes_known_mics(self) -> None:
        async def port_open(h: str, p: int, t: float) -> bool:
            return h == "192.168.1.36" and t == autosetup.CALM_TIMEOUT

        with mock.patch.object(autosetup, "_port_open", port_open), \
                mock.patch.object(autosetup, "rtsp_status", lambda u, *_: 200 if u.endswith("mic1") else 404), \
                mock.patch.object(autosetup, "SETTLE_PAUSE", 0), mock.patch.object(autosetup, "lan_neighbors", return_value=[]):
            res = asyncio.run(autosetup.scan_net_mics(["192.168.1.40"], known=["192.168.1.36"]))
        self.assertEqual([r["url"] for r in res], ["rtsp://192.168.1.36:8554/mic1"])

    def test_settled_stops_at_first_answer(self) -> None:
        answers = iter([None, False, True])

        async def check() -> bool | None:
            return next(answers)

        self.assertIs(asyncio.run(autosetup._settled(check, pause=0)), False)   # "not ONVIF" is an answer, no retry


if __name__ == "__main__":
    unittest.main()
