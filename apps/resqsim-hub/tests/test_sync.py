"""Abgleich Monitor ↔ Kamera: Wert je Kamera (delay_ms) und Blink-Befehl an den Monitor."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub.settings import load_settings

LAPTOP = ("127.0.0.1", 50000)


class TestSync(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        s = load_settings()
        s.mediamtx = None
        self.app = appmod.create_app(s)
        self.c = TestClient(self.app, client=LAPTOP)
        self.cam = self.c.post("/api/cameras", json={"kind": "browser", "name": "Totale"}).json()

    def tearDown(self) -> None:
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def test_delay_saved_clamped_and_kept(self) -> None:
        self.assertEqual(self.cam["delay_ms"], 0)
        r = self.c.patch(f"/api/cameras/{self.cam['id']}", json={"delay_ms": 812.4})
        self.assertEqual(r.json()["delay_ms"], 812)
        self.assertEqual(self.c.patch(f"/api/cameras/{self.cam['id']}", json={"delay_ms": 99999}).json()["delay_ms"], 5000)
        self.assertEqual(self.c.patch(f"/api/cameras/{self.cam['id']}", json={"delay_ms": "x"}).status_code, 400)
        self.c.patch(f"/api/cameras/{self.cam['id']}", json={"delay_ms": 640})
        # Ändern der Kamera (Speichern im Dialog) behält den Abgleich
        r = self.c.post("/api/cameras", json={"id": self.cam["id"], "kind": "browser", "name": "Totale 2"})
        self.assertEqual(r.json()["delay_ms"], 640)
        self.assertEqual(self.c.get("/api/info").json()["cameras"][0]["delay_ms"], 640)

    def test_flash_needs_monitor(self) -> None:
        self.assertEqual(self.c.post("/api/sync/flash", json={}).status_code, 409)
        with self.c.websocket_connect("/sim") as ws:
            ws.send_json({"hello": "device"})
            r = self.c.post("/api/sync/flash", json={"s": 99})
            self.assertEqual(r.json()["s"], 20)  # höchstens 20 s
            for _ in range(5):
                m = ws.receive_json()
                if "flash" in m:
                    self.assertEqual(m["flash"]["s"], 20)
                    break
            else:
                self.fail("kein Blink-Befehl am Monitor")

    def test_flash_only_zentrale(self) -> None:
        lan = TestClient(self.app, client=("192.168.77.20", 1))
        self.assertIn(lan.post("/api/sync/flash", json={}).status_code, (401, 403))
        self.assertIn(lan.patch(f"/api/cameras/{self.cam['id']}", json={"delay_ms": 1}).status_code, (401, 403))


if __name__ == "__main__":
    unittest.main()
