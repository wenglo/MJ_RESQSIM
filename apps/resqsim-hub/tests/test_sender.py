"""Kamera eines anderen Geräts (camera.html): der Sende-Link erlaubt genau das Senden auf diese eine Kamera.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from resqsim_hub import app as appmod
from resqsim_hub.access import publish_target
from resqsim_hub.settings import load_settings

LAPTOP = ("127.0.0.1", 50000)
CF = {"cf-connecting-ip": "203.0.113.9"}  # über den Tunnel


class TestSender(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        s = load_settings()
        s.ffmpeg = None  # kein echtes Umwandeln: der Ingest schließt dann mit 4500 (nach bestandener Prüfung)
        self.app = appmod.create_app(s)
        self.lap = TestClient(self.app, client=LAPTOP, follow_redirects=False)
        self.cam = self.lap.post("/api/cameras", json={"kind": "browser", "name": "Handy Kollege"}).json()
        self.lap.post("/api/cameras", json={"kind": "browser", "name": "Andere"})
        link = self.lap.get(f"/api/cameras/{self.cam['id']}/send-link").json()["lan"]
        self.s = parse_qs(urlsplit(link).query)["s"][0]

    def tearDown(self) -> None:
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def remote(self) -> TestClient:
        return TestClient(self.app, client=LAPTOP, follow_redirects=False)  # cloudflared kommt von 127.0.0.1

    def test_publish_target(self) -> None:
        self.assertEqual(publish_target("/media/webrtc/cam1/whip"), "cam1")
        self.assertEqual(publish_target("/media/webrtc/cam1/whip/abc-123"), "cam1")
        self.assertEqual(publish_target("/media/ingest/monitor"), "monitor")
        self.assertIsNone(publish_target("/media/webrtc/cam1/whep"))

    def test_token_hidden_from_everyone_but_link(self) -> None:
        self.assertNotIn("send_token", self.cam)
        self.assertNotIn(self.s.split(".")[1], json.dumps(self.lap.get("/api/info").json()))

    def test_link_over_tunnel(self) -> None:
        c = self.remote()
        self.assertEqual(c.get("/camera.html", headers=CF).status_code, 401)  # ohne Link: nichts
        r = c.get(f"/camera.html?s={self.s}", headers=CF)
        self.assertEqual((r.status_code, r.headers["location"]), (303, "/camera.html"))  # Schlüssel raus aus der Adresse
        self.assertIn("resqsim_send=", r.headers["set-cookie"])
        self.assertIn("Secure", r.headers["set-cookie"])
        c.cookies.set("resqsim_send", self.s)  # Secure-Cookie: der Testclient (http) schickt es nicht von selbst zurück
        self.assertEqual(c.get("/api/sender", headers=CF).json(), {"id": self.cam["id"], "name": "Handy Kollege"})
        # … sonst nichts: keine anderen Ansichten, keine Zentrale
        self.assertEqual(c.get("/instructor.html", headers=CF).status_code, 401)
        self.assertEqual(c.get("/monitor", headers=CF).status_code, 401)
        self.assertIn(c.get("/api/system", headers=CF).status_code, (401, 403))

    def test_publish_only_own_camera(self) -> None:
        c = self.remote()
        c.cookies.set("resqsim_send", self.s)
        # eigene Kamera: Prüfung bestanden (WHIP geht an den – hier nicht laufenden – Medienserver weiter)
        self.assertNotIn(c.post(f"/media/webrtc/{self.cam['id']}/whip", content=b"v=0", headers=CF).status_code, (401, 403))
        with self.assertRaises(WebSocketDisconnect) as e:
            with c.websocket_connect(f"/media/ingest/{self.cam['id']}", headers=CF) as ws:
                ws.receive_text()
        self.assertEqual(e.exception.code, 4500)  # angenommen, nur ffmpeg fehlt
        # andere Kamera und Monitor: abgewiesen
        self.assertIn(c.post("/media/webrtc/cam2/whip", content=b"v=0", headers=CF).status_code, (401, 403))
        self.assertIn(c.post("/media/webrtc/monitor/whip", content=b"v=0", headers=CF).status_code, (401, 403))
        with self.assertRaises(WebSocketDisconnect) as e:
            with c.websocket_connect("/media/ingest/cam2", headers=CF) as ws:
                ws.receive_text()
        self.assertEqual(e.exception.code, 4401)

    def test_without_link_no_publishing(self) -> None:
        lan = TestClient(self.app, client=("192.168.77.20", 1), follow_redirects=False)
        self.assertIn(lan.post(f"/media/webrtc/{self.cam['id']}/whip", content=b"v=0").status_code, (401, 403))
        self.assertEqual(lan.get("/api/sender").status_code, 401)
        self.assertEqual(lan.get(f"/api/cameras/{self.cam['id']}/send-link").status_code, 401)  # Link nur für die Zentrale

    def test_renew_invalidates_link(self) -> None:
        self.lap.post("/api/access/renew")
        c = self.remote()
        self.assertEqual(c.get(f"/camera.html?s={self.s}", headers=CF).status_code, 401)

    def test_edit_keeps_link(self) -> None:
        self.lap.post("/api/cameras", json={"id": self.cam["id"], "kind": "browser", "name": "Neu"})
        c = self.remote()
        self.assertEqual(c.get(f"/camera.html?s={self.s}", headers=CF).status_code, 303)

    def test_media_config(self) -> None:
        cfg = json.loads((Path(self.tmp.name) / "mediamtx.json").read_text())
        self.assertEqual(cfg["paths"][self.cam["id"]], {"source": "publisher", "overridePublisher": True})


if __name__ == "__main__":
    unittest.main()
