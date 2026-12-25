"""Zugang (access.py + AccessGuard in guard.py): wer darf was.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
Läuft mit einem eigenen, leeren Datenordner – der echte data/-Ordner bleibt unberührt.
"""
from __future__ import annotations

import json
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from resqsim_hub import access
from resqsim_hub import app as appmod
from resqsim_hub.access import ADMIN, INSTRUCTOR, MONITOR, NONE, VIEWER, RateLimited, Sessions, required_level
from resqsim_hub.cameras import Camera, CameraStore
from resqsim_hub.routes.cameras import onvif_port
from resqsim_hub.settings import REPO_DIR, load_settings

LAN = ("192.168.77.50", 50000)       # ein Gerät im WLAN
LAPTOP = ("127.0.0.1", 50000)        # der Laptop selbst
CF = {"cf-connecting-ip": "203.0.113.9"}  # über den Tunnel


class TestPolicy(unittest.TestCase):
    def test_pages(self) -> None:
        self.assertEqual(required_level("GET", "/center.html"), ADMIN)
        self.assertEqual(required_level("GET", "/instructor.html"), INSTRUCTOR)
        self.assertEqual(required_level("GET", "/"), MONITOR)
        self.assertEqual(required_level("GET", "/index.html"), MONITOR)
        self.assertEqual(required_level("GET", "/audience.html"), VIEWER)
        self.assertEqual(required_level("GET", "/observer.html"), VIEWER)
        self.assertEqual(required_level("GET", "/assets/center-abc.js"), VIEWER)

    def test_api(self) -> None:
        self.assertEqual(required_level("GET", "/api/info"), VIEWER)
        self.assertEqual(required_level("POST", "/api/login"), VIEWER)
        self.assertEqual(required_level("GET", "/api/recordings/r1"), VIEWER)          # Wiedergabe beim Publikum
        self.assertEqual(required_level("GET", "/api/recordings/r1/files/a.mp4"), VIEWER)
        self.assertEqual(required_level("DELETE", "/api/recordings/r1"), INSTRUCTOR)
        self.assertEqual(required_level("GET", "/api/recordings"), INSTRUCTOR)
        self.assertEqual(required_level("GET", "/api/recordings/r1/exports"), INSTRUCTOR)
        self.assertEqual(required_level("POST", "/api/stage"), INSTRUCTOR)
        self.assertEqual(required_level("PUT", "/api/observers/round"), INSTRUCTOR)
        self.assertEqual(required_level("DELETE", "/api/observers/round/round-0001"), INSTRUCTOR)
        self.assertEqual(required_level("POST", "/api/recording/start"), INSTRUCTOR)
        self.assertEqual(required_level("PATCH", "/api/settings"), INSTRUCTOR)
        for p in ("/api/system", "/api/cameras", "/api/qr/instructor.svg", "/api/profiles", "/api/identify",
                  "/api/access/renew", "/api/audio-devices", "/api/irgendwas-neues"):
            self.assertEqual(required_level("GET", p), ADMIN, p)

    def test_media(self) -> None:
        self.assertEqual(required_level("POST", "/media/webrtc/monitor/whip"), MONITOR)
        self.assertEqual(required_level("PATCH", "/media/webrtc/monitor/whip/abc"), MONITOR)
        self.assertEqual(required_level("POST", "/media/webrtc/cam1/whep"), VIEWER)
        self.assertEqual(required_level("GET", "/media/ingest/monitor"), MONITOR)
        self.assertEqual(required_level("GET", "/media/hls/cam1/index.m3u8"), VIEWER)


class TestSessions(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "session.json"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_levels_and_renew(self) -> None:
        s = Sessions(self.path)
        tok = s.public()["tokens"]
        self.assertEqual(s.level_of(tok["monitor"]), MONITOR)
        self.assertEqual(s.level_of(tok["instructor"]), INSTRUCTOR)
        self.assertEqual(s.level_of(tok["admin"]), ADMIN)
        self.assertEqual(s.level_of("falsch"), NONE)
        self.assertEqual(s.level_of(""), NONE)
        self.assertRegex(s.pin, r"^\d{6}$")
        # bleibt über einen Neustart erhalten
        self.assertEqual(Sessions(self.path).level_of(tok["instructor"]), INSTRUCTOR)
        s.renew()
        self.assertEqual(s.level_of(tok["instructor"]), NONE)

    def test_pin_and_rate_limit(self) -> None:
        s = Sessions(self.path)
        self.assertEqual(s.check_pin("a", s.pin), s.public()["tokens"]["instructor"])
        self.assertEqual(s.check_pin("a", s.pin[:3] + " " + s.pin[3:]), s.public()["tokens"]["instructor"])  # Leerzeichen egal
        for _ in range(access.PIN_TRIES):
            self.assertIsNone(s.check_pin("b", "000000" if s.pin != "000000" else "111111"))
        with self.assertRaises(RateLimited):
            s.check_pin("b", s.pin)  # auch die richtige PIN wird erst nach der Wartezeit angenommen
        self.assertTrue(s.check_pin("c", s.pin))  # anderes Gerät ist nicht betroffen

    def test_idle_expiry_but_never_while_busy(self) -> None:
        busy = {"v": True}
        s = Sessions(self.path, busy=lambda: busy["v"])
        tok = s.public()["tokens"]["instructor"]
        s.data["used_ms"] = int((time.time() - access.IDLE_S - 10) * 1000)
        self.assertEqual(s.level_of(tok), INSTRUCTOR)  # Monitor/Instruktor verbunden: läuft nicht ab
        s.data["used_ms"] = int((time.time() - access.IDLE_S - 10) * 1000)
        busy["v"] = False
        self.assertEqual(s.level_of(tok), NONE)


# Adresse → Seite im Repo, wie in vite.config.ts (PAGES)
PAGES = {
    "index.html": "apps/monitor/index.html",
    "instructor.html": "apps/instructor/index.html",
    "center.html": "apps/center/index.html",
    "audience.html": "apps/audience/index.html",
    "camera.html": "apps/audience/camera.html",
}


class TestGuard(unittest.TestCase):
    """Ganze App mit eigenem Datenordner; ohne Lifespan (kein Medienserver, kein Tunnel)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls._data, cls._web = appmod.DATA_DIR, appmod.WEB_DIR
        appmod.DATA_DIR = Path(cls.tmp.name)
        # Seiten aus den Quellen statt aus dist-web: die Tests laufen auch ohne vorheriges npm run build:web (CI)
        web = Path(cls.tmp.name) / "web"
        web.mkdir()
        for name, page in PAGES.items():
            shutil.copy(REPO_DIR / page, web / name)
        appmod.WEB_DIR = web
        CameraStore(Path(cls.tmp.name) / "cameras.json").upsert(Camera(id="cam1", name="Bett", kind="rtsp"))
        cls.settings = load_settings()
        cls.settings.access_key = "KEY123"
        cls.app = appmod.create_app(cls.settings)
        cls.tokens = json.loads((Path(cls.tmp.name) / "session.json").read_text())["tokens"]
        cls.pin = json.loads((Path(cls.tmp.name) / "session.json").read_text())["pin"]

    @classmethod
    def tearDownClass(cls) -> None:
        appmod.DATA_DIR, appmod.WEB_DIR = cls._data, cls._web
        cls.tmp.cleanup()

    def client(self, addr=LAN) -> TestClient:
        return TestClient(self.app, client=addr, follow_redirects=False)

    def test_lan_device_without_login(self) -> None:
        c = self.client()
        self.assertEqual(c.get("/audience.html").status_code, 200)
        self.assertEqual(c.get("/api/info").status_code, 200)
        r = c.get("/instructor.html")
        self.assertEqual(r.status_code, 401)
        self.assertIn("PIN", r.text)
        self.assertEqual(c.get("/monitor").status_code, 401)
        self.assertIn("PIN", c.get("/monitor").text)
        self.assertIn("eigenen Link", c.get("/center.html").text)
        self.assertEqual(c.get("/api/system").status_code, 401)
        self.assertEqual(c.post("/api/stage", json={"banner": "x"}).status_code, 401)
        self.assertIsNone(c.get("/api/info").json()["accessKey"])

    def test_laptop_is_admin(self) -> None:
        c = self.client(LAPTOP)
        self.assertEqual(c.get("/center.html").status_code, 200)
        r = c.get("/api/system")
        self.assertEqual(r.status_code, 200)
        self.assertRegex(r.json()["access"]["pin"], r"^\d{6}$")

    def test_tunnel_from_localhost_is_not_admin(self) -> None:
        """cloudflared verbindet sich von 127.0.0.1 – mit cf-connecting-ip ist das trotzdem „von außen“."""
        c = self.client(LAPTOP)
        self.assertEqual(c.get("/api/info", headers=CF).status_code, 401)
        self.assertEqual(c.get("/api/info?key=KEY123", headers=CF).status_code, 200)
        r = c.get("/audience.html?key=KEY123", headers=CF)  # Schlüssel → Cookie, Adresse ohne Schlüssel
        self.assertEqual((r.status_code, r.headers["location"]), (303, "/audience.html"))
        self.assertIn("eigenen Link", c.get("/center.html?key=KEY123", headers=CF).text)  # … aber keine Zentrale
        self.assertEqual(c.get(f"/center.html?t={self.tokens['admin']}", headers=CF).status_code, 303)  # Admin-Link schon

    def test_token_link_sets_cookie_and_redirects(self) -> None:
        c = self.client()
        r = c.get(f"/instructor.html?t={self.tokens['instructor']}")
        self.assertEqual(r.status_code, 303)
        self.assertEqual(r.headers["location"], "/instructor.html")
        self.assertIn(access.AUTH_COOKIE, r.headers["set-cookie"])
        self.assertEqual(c.get("/instructor.html").status_code, 200)  # Cookie gemerkt
        self.assertEqual(c.get("/api/recordings").status_code, 200)
        # ändern nur als steuerndes Gerät (test_control.py) – ohne Steuerung: 403
        self.assertEqual(c.post("/api/stage", json={"banner": ""}).status_code, 403)
        self.assertEqual(c.get("/api/system").status_code, 403)  # Instruktor ist nicht Zentrale

    def test_voice_of_god_publish_needs_controlling_instructor(self) -> None:
        """Announcements reach the simulation room: sending on path "vog" needs instructor level, and only the
        controlling instructor device (or the laptop/center) may speak – not every viewer in the WLAN."""
        url = "/media/webrtc/vog/whip"
        sdp = {"content-type": "application/sdp"}
        self.assertEqual(self.client().post(url, content="v=0", headers=sdp).status_code, 401)          # viewer in the LAN
        c = self.client()
        c.get(f"/instructor.html?t={self.tokens['instructor']}")                                          # instructor cookie
        self.assertEqual(c.post(url, content="v=0", headers={**sdp, "x-resqsim-client": "not-in-control"}).status_code, 403)
        laptop = self.client(LAPTOP)
        # passes the guard; the media server behind it is replaced – a test must never reach a running MediaMTX
        with mock.patch.object(httpx.AsyncClient, "send", mock.AsyncMock(return_value=httpx.Response(201, stream=httpx.ByteStream(b"v=0")))):
            self.assertEqual(laptop.post(url, content="v=0", headers=sdp).status_code, 201)

    def test_talking_flag_only_from_controlling_instructor(self) -> None:
        """Muting the room sound (talkback live) is an instructor action like sending on "vog"."""
        self.assertEqual(required_level("PUT", "/api/talkback/live"), INSTRUCTOR)
        self.assertEqual(self.client().put("/api/talkback/live", json={"live": True}).status_code, 401)
        c = self.client()
        c.get(f"/instructor.html?t={self.tokens['instructor']}")
        r = c.put("/api/talkback/live", json={"live": True}, headers={"x-resqsim-client": "not-in-control"})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client(LAPTOP).put("/api/talkback/live", json={"live": False}).status_code, 200)

    def test_recording_api_rejects_unsafe_ids(self) -> None:
        """Ungültige Aufnahme-Kennungen ergeben 400 (nicht 500) – auch beim Löschen eines Exports."""
        c = self.client(LAPTOP)
        self.assertEqual(c.get("/api/recordings/a.b").status_code, 400)
        self.assertEqual(c.get("/api/recordings/gibtsnicht").status_code, 404)
        self.assertEqual(c.get("/api/recordings/a.b/exports").status_code, 400)
        self.assertEqual(c.delete("/api/recordings/a.b/exports/x.mp4").status_code, 400)
        self.assertEqual(c.delete("/api/recordings/rec1/exports/x.mp4").status_code, 200)   # nicht vorhanden: egal
        self.assertEqual(c.post("/api/recordings/gibtsnicht/export", json={"audio": ["cam9"]}).status_code, 404)

    def test_camera_port_checked(self) -> None:
        """Ein ungültiger ONVIF-Port ergibt 400, bevor eine Kamera im Netz abgefragt wird."""
        c = self.client(LAPTOP)
        for port in ("abc", 0, 70000, [1]):
            r = c.post("/api/cameras/probe", json={"ip": "192.168.77.9", "port": port})
            self.assertEqual(r.status_code, 400, port)
            self.assertIn("Port", r.json()["detail"])
        self.assertEqual(onvif_port("", 80), 80)
        self.assertEqual(onvif_port(None, 8080), 8080)
        self.assertEqual(onvif_port("8000", 80), 8000)
        # Abgleich: Text oder „Infinity“ → 400 (unbekannte Kamera vorher 404)
        self.assertEqual(c.patch("/api/cameras/cam9", json={"delay_ms": 5}).status_code, 404)
        for bad in ('"x"', "Infinity", "NaN", "1e400"):    # roh gesendet: Pythons JSON liest Infinity/NaN
            r = c.patch("/api/cameras/cam1", content=f'{{"delay_ms": {bad}}}', headers={"content-type": "application/json"})
            self.assertEqual(r.status_code, 400, bad)
        self.assertEqual(c.patch("/api/cameras/cam1", json={"delay_ms": 9999}).json()["delay_ms"], 5000)

        c = self.client()
        c.cookies.set(access.AUTH_COOKIE, self.tokens["monitor"])
        self.assertEqual(c.get("/monitor").status_code, 200)
        self.assertEqual(c.get("/instructor.html").status_code, 401)

    def test_root_is_center(self) -> None:
        """„/“ = Zentrale (Laptop, Zentrale-Link); sonst weiter zum Monitor – alte Monitor-Links mit ?t= gehen weiter."""
        lap = self.client(LAPTOP)
        r = lap.get("/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("<title>MJ_RESQSIM – Zentrale</title>", r.text)
        self.assertNotIn("Zentrale</title>", lap.get("/monitor").text)
        self.assertEqual(lap.get("/monitor").status_code, 200)
        self.assertEqual(lap.get("/monitor/").status_code, 200)
        c = self.client()
        r = c.get(f"/?t={self.tokens['monitor']}")
        self.assertEqual((r.status_code, r.headers["location"]), (307, f"/monitor?t={self.tokens['monitor']}"))
        r = c.get(r.headers["location"])
        self.assertEqual((r.status_code, r.headers["location"]), (303, "/monitor"))  # Schlüssel gemerkt, Adresse sauber
        self.assertEqual(c.get("/monitor").status_code, 200)
        self.assertEqual(c.get("/").status_code, 307)  # Monitor-Gerät: „/“ bleibt der Monitor
        admin = self.client()
        r = admin.get(f"/?t={self.tokens['admin']}")
        self.assertEqual((r.status_code, r.headers["location"]), (303, "/"))
        self.assertIn("Zentrale</title>", admin.get("/").text)

    def test_pin_login(self) -> None:
        c = self.client(("192.168.77.51", 1))
        self.assertEqual(c.post("/api/login", json={"pin": "x"}).status_code, 401)
        r = c.post("/api/login", json={"pin": self.pin})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(c.get("/instructor.html").status_code, 200)

    def test_relay_roles(self) -> None:
        c = self.client()
        with c.websocket_connect("/sim") as ws:  # Zuschauen geht
            ws.send_text(json.dumps({"hello": "viewer"}))
        with c.websocket_connect("/sim") as ws:  # Instruktor ohne Anmeldung: abgewiesen
            ws.send_text(json.dumps({"hello": "instructor"}))
            self.assertEqual(json.loads(ws.receive_text()), {"denied": "instructor"})
            with self.assertRaises(WebSocketDisconnect) as e:
                ws.receive_text()
            self.assertEqual(e.exception.code, 4403)
        c.cookies.set(access.AUTH_COOKIE, self.tokens["instructor"])
        with c.websocket_connect("/sim") as ws:
            ws.send_text(json.dumps({"hello": "instructor"}))
            self.assertIn("control", json.loads(ws.receive_text()))  # angenommen: Stand der Steuerung kommt

    def test_hub_hides_links_from_audience(self) -> None:
        with self.client().websocket_connect("/hub") as ws:
            snap = json.loads(ws.receive_text())
            self.assertIsNone((snap.get("tunnel") or {}).get("links"))

    def test_ingest_needs_monitor(self) -> None:
        with self.assertRaises(WebSocketDisconnect) as e, self.client().websocket_connect("/media/ingest/monitor") as ws:
            ws.receive_text()
        self.assertEqual(e.exception.code, 4401)

    def test_renew_logs_everyone_out(self) -> None:
        c = self.client()
        c.cookies.set(access.AUTH_COOKIE, self.tokens["instructor"])
        self.assertEqual(c.get("/instructor.html").status_code, 200)
        r = self.client(LAPTOP).post("/api/access/renew")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(c.get("/instructor.html").status_code, 401)
        type(self).tokens = r.json()["tokens"]
        type(self).pin = r.json()["pin"]


if __name__ == "__main__":
    unittest.main()
