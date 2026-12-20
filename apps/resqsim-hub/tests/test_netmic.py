"""Netz-Mikrofon: Ton-Stream eines anderen Geräts im Netz (Raspberry Pi mit MediaMTX, Audio-over-IP-Encoder) als
Mikrofon – live hörbar, eigene Spur in der Aufnahme wie ein Mikrofon am Laptop.

Anlass: Im Simulationsraum soll ein Raspberry Pi den Funkempfänger aufnehmen und per LAN ins Netz schicken; der Hub
kannte bisher nur Mikrofone direkt am Laptop (DirectShow).

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_netmic -v
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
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


if __name__ == "__main__":
    unittest.main()
