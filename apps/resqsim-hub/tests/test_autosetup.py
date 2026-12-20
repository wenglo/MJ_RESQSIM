"""Kameras automatisch einrichten (autosetup.py): Zugangsdaten finden, Suche mit Anmeldung, Hinzufügen mit einem Klick,
Kamera mit neuer IP-Adresse von selbst wiederfinden – ohne echte Kamera.

Anlass: Eine WLAN-Kamera war nach dem Neu-Einrichten in der Hersteller-App wieder auf Werkseinstellung (admin/admin);
die Zentrale fand sie, die Anmeldung mit dem alten Passwort schlug aber fehl.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import asyncio
import hashlib
import re
import socket
import tempfile
import threading
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub import autosetup, setup_tools
from resqsim_hub import cameras as camlib
from resqsim_hub.cameras import Camera
from resqsim_hub.context import HubContext
from resqsim_hub.settings import load_settings

NOT_AUTH = "ONVIF operation 'GetDeviceInformation' failed: SOAP Error: code=s:Sender, subcode=NotAuthorized"
RTSP = "rtsp://{ip}:5543/abc/live/channel{n}"


def fake_probe(ok: dict[str, tuple[str, str]], calls: list[tuple[str, str, str]] | None = None):
    """Kameras nach IP: richtige Zugangsdaten → Ergebnis wie probe_onvif; falsche → NotAuthorized; unbekannt → nicht erreichbar."""
    def probe(ip: str, port: int, user: str, pw: str, timeout: int = 8) -> dict[str, Any]:
        if calls is not None:
            calls.append((ip, user, pw))
        if ip not in ok:
            raise RuntimeError(f"{ip}:{port} antwortet nicht.")
        if ok[ip] != (user, pw):
            raise Exception(NOT_AUTH)
        live = {"name": "P2", "uri": RTSP.format(ip=ip, n=1), "width": 640, "height": 360}
        rec = {"name": "P1", "uri": RTSP.format(ip=ip, n=0), "width": 2304, "height": 1296}
        return {"info": {"manufacturer": "Happytimesoft", "model": "IPCamera", "serial": f"SN-{ip}"},
                "profiles": [rec, live], "live": live, "record": rec}
    return probe


class TestFindLogin(unittest.TestCase):
    def test_candidates_known_first_without_duplicates(self) -> None:
        c = autosetup.login_candidates([("admin", "geheim"), ("admin", "admin"), ("", "x"), ("admin", "geheim")])
        self.assertEqual(c[0], ("admin", "geheim", "bekannt"))
        self.assertEqual(c[1], ("admin", "admin", "bekannt"))        # bekannt hat Vorrang vor „werk“
        self.assertNotIn(("admin", "admin", "werk"), c)
        self.assertEqual(len(c), len(set((u, p) for u, p, _ in c)))
        self.assertLessEqual(len(autosetup.login_candidates((f"u{i}", "p") for i in range(20))), autosetup.MAX_TRIES)

    def test_factory_login_after_rejected_known(self) -> None:
        calls: list[tuple[str, str, str]] = []
        cands = autosetup.login_candidates([("admin", "rkmattsee")])
        res = autosetup.find_login("10.0.0.5", 8000, cands, fake_probe({"10.0.0.5": ("admin", "admin")}, calls))
        self.assertEqual((res["status"], res["user"], res["password"], res["source"]), ("ok", "admin", "admin", "werk"))
        self.assertEqual([c[2] for c in calls], ["rkmattsee", "admin"])

    def test_stops_when_unreachable_and_reports_all_rejected(self) -> None:
        calls: list[tuple[str, str, str]] = []
        res = autosetup.find_login("10.0.0.9", 80, autosetup.login_candidates([]), fake_probe({}, calls))
        self.assertEqual(res["status"], "error")
        self.assertEqual(len(calls), 1)                              # nicht erreichbar: keine weiteren Versuche
        res = autosetup.find_login("10.0.0.5", 80, autosetup.login_candidates([]), fake_probe({"10.0.0.5": ("x", "y")}))
        self.assertEqual(res, {"status": "login"})

    def test_auth_error_detection(self) -> None:
        self.assertTrue(autosetup.is_auth_error(Exception(NOT_AUTH)))
        self.assertTrue(autosetup.is_auth_error(Exception("401 Client Error: Unauthorized")))
        self.assertFalse(autosetup.is_auth_error(RuntimeError("10.0.0.9:80 antwortet nicht.")))

    def test_login_cache_expires(self) -> None:
        t = [0.0]
        cache = autosetup.LoginCache(clock=lambda: t[0])
        cache.put("10.0.0.5", 8000, "admin", "admin")
        self.assertEqual(cache.get("10.0.0.5", 8000), ("admin", "admin"))
        self.assertIsNone(cache.get("10.0.0.5", 80))
        t[0] = autosetup.LOGIN_TTL + 1
        self.assertIsNone(cache.get("10.0.0.5", 8000))


class TestScan(unittest.TestCase):
    def test_only_small_private_networks(self) -> None:
        hosts = autosetup.scan_hosts([("192.168.0.10", 24), ("10.44.214.7", 23), ("169.254.2.65", 16),
                                      ("203.0.113.5", 24), ("192.168.137.1", 24)])
        self.assertEqual(len(hosts), 2 * 254 - 2)                    # zwei /24-Netze ohne eigene Adressen
        self.assertNotIn("192.168.0.10", hosts)
        self.assertFalse([h for h in hosts if h.startswith(("10.44.", "169.254.", "203.0.113."))])
        self.assertEqual(autosetup.scan_hosts([("kaputt", 24)]), [])

    def test_merge_prefers_discovery(self) -> None:
        disc = [{"host": "10.0.0.5", "port": 80, "name": "Cam"}]
        scan = [{"host": "10.0.0.5", "port": 8000, "via": "scan"}, {"host": "10.0.0.7", "port": 8000, "via": "scan"}]
        self.assertEqual([(d["host"], d["port"]) for d in autosetup.merge_found(disc, scan)],
                         [("10.0.0.5", 80), ("10.0.0.7", 8000)])

    def test_scan_checks_onvif_on_open_ports(self) -> None:
        opened = {("10.0.0.5", 80), ("10.0.0.5", 8000), ("10.0.0.6", 80)}

        async def port_open(h: str, p: int, t: float) -> bool:
            return (h, p) in opened

        async def is_onvif(_c: Any, h: str, p: int) -> bool:
            return (h, p) == ("10.0.0.5", 8000)                      # 10.0.0.6:80 ist nur eine Webseite

        with mock.patch.object(autosetup, "_port_open", port_open), mock.patch.object(autosetup, "_is_onvif", is_onvif):
            res = asyncio.run(autosetup.scan_onvif(["10.0.0.5", "10.0.0.6", "10.0.0.8"]))
        self.assertEqual(res, [{"host": "10.0.0.5", "port": 8000, "name": "", "hardware": "", "via": "scan"}])


class FakeRtsp:
    """Mini-RTSP-Server für DESCRIBE: Modus deny (immer 403, wie die Kamera mit ausgeschaltetem ONVIF-Schalter), ok (200)
    oder digest (401 mit Digest-Aufforderung; 200 nur bei richtiger Antwort für admin/geheim)."""

    def __init__(self, mode: str) -> None:
        self.mode = mode
        self.srv = socket.create_server(("127.0.0.1", 0))
        self.port = self.srv.getsockname()[1]
        threading.Thread(target=self._serve, daemon=True).start()

    def _reply(self, req: str) -> str:
        if self.mode == "deny":
            return "403 Forbidden"
        if self.mode == "ok":
            return "200 OK"
        m = re.search(r'Authorization: Digest .*uri="([^"]+)".*response="([^"]+)"', req)
        if not m:
            return '401 Unauthorized\r\nWWW-Authenticate: Digest realm="cam", nonce="n1"'
        md5 = lambda x: hashlib.md5(x.encode()).hexdigest()  # noqa: E731
        want = md5(f"{md5('admin:cam:geheim')}:n1:{md5('DESCRIBE:' + m.group(1))}")
        return "200 OK" if m.group(2) == want else "401 Unauthorized"

    def _serve(self) -> None:
        with self.srv:
            conn, _ = self.srv.accept()
        with conn:
            buf = b""
            while chunk := conn.recv(4096):
                buf += chunk
                while b"\r\n\r\n" in buf:
                    req, buf = buf.split(b"\r\n\r\n", 1)
                    text = req.decode()
                    cseq = re.search(r"CSeq: (\d+)", text).group(1)  # type: ignore[union-attr]
                    conn.sendall(f"RTSP/1.0 {self._reply(text)}\r\nCSeq: {cseq}\r\n\r\n".encode())

    def url(self) -> str:
        return f"rtsp://127.0.0.1:{self.port}/b80f/live/channel1"


class TestStreamCheck(unittest.TestCase):
    """Anlass: Kamera (Happytimesoft, RTSP 5543) nahm die ONVIF-Anmeldung admin/admin an, sperrte den Stream aber mit 403,
    bis in der App der ONVIF-Schalter an und ein Passwort vergeben war. Die Suche meldete „bereit“, die Kamera wurde
    hinzugefügt – und lieferte nie ein Bild."""

    def test_gesperrter_stream(self) -> None:
        self.assertEqual(camlib.rtsp_status(FakeRtsp("deny").url(), "admin", "admin"), 403)

    def test_offener_stream(self) -> None:
        self.assertEqual(camlib.rtsp_status(FakeRtsp("ok").url(), "", ""), 200)

    def test_digest_anmeldung(self) -> None:
        self.assertEqual(camlib.rtsp_status(FakeRtsp("digest").url(), "admin", "geheim"), 200)
        self.assertEqual(camlib.rtsp_status(FakeRtsp("digest").url(), "admin", "falsch"), 401)

    def test_nicht_pruefbar_blockiert_nicht(self) -> None:
        srv = socket.create_server(("127.0.0.1", 0))
        port = srv.getsockname()[1]
        srv.close()
        self.assertIsNone(camlib.rtsp_status(f"rtsp://127.0.0.1:{port}/x", "admin", "admin", timeout=1))
        self.assertIsNone(camlib.rtsp_status("http://127.0.0.1/x", "", ""))

    def test_suche_meldet_gesperrten_stream_und_probiert_nicht_weiter(self) -> None:
        calls: list[tuple[str, str, str]] = []

        def probe(ip: str, port: int, user: str, pw: str) -> dict[str, Any]:
            calls.append((ip, user, pw))
            raise camlib.StreamDenied(camlib.STREAM_DENIED)

        res = autosetup.find_login("10.0.0.5", 8000, autosetup.login_candidates([]), probe)
        self.assertEqual(res["status"], "stream")
        self.assertEqual(res["user"], "admin")
        self.assertIn("ONVIF einschalten", res["error"])
        self.assertEqual(len(calls), 1)
        self.assertFalse(autosetup.is_auth_error(camlib.StreamDenied(camlib.STREAM_DENIED)))


class TestSavedLogins(unittest.TestCase):
    """Wer seinen Kameras immer dasselbe Passwort gibt (in der Hersteller-App vergeben), trägt es nur einmal ein."""

    def test_merken_neueste_zuerst_ohne_doppelte(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            s = autosetup.SavedLogins(Path(d) / "camera_logins.json")
            self.assertEqual(s.list(), [])                            # noch keine Datei
            s.remember("admin", "eins")
            s.remember("admin", "zwei")
            s.remember("admin", "eins")
            s.remember("", "ohne-benutzer")
            self.assertEqual(s.list(), [("admin", "eins"), ("admin", "zwei")])
            for i in range(10):
                s.remember("u", str(i))
            self.assertEqual(len(s.list()), autosetup.SavedLogins.MAX)

    def test_kaputte_datei(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "camera_logins.json").write_text("[kein json", encoding="utf-8")
            self.assertEqual(autosetup.SavedLogins(Path(d) / "camera_logins.json").list(), [])

    def test_gemerkte_vor_werkseinstellungen(self) -> None:
        c = autosetup.login_candidates([("admin", "rkmattsee")])
        self.assertEqual(c[0], ("admin", "rkmattsee", "bekannt"))
        self.assertIn(("admin", "admin", "werk"), c)


class TestRelocateScan(unittest.TestCase):
    """Anlass: Kamera ohne WS-Discovery-Antwort wechselte vom Handy-Hotspot ans Router-WLAN (neue Adresse) – die
    automatische Wiederfindung suchte nur per WS-Discovery und fand sie nie."""

    def run_relocate(self, scan: bool) -> dict[str, Any] | None:
        cam = Camera(id="cam1", ip="10.167.207.229", onvif_port=8000, user="admin", password="pw",
                     info={"serial": "SN-192.168.1.40"})
        with mock.patch.object(setup_tools, "discover", return_value=[]), \
                mock.patch.object(autosetup, "lan_networks", return_value=[("192.168.1.2", 24)]), \
                mock.patch.object(autosetup, "scan_onvif", mock.AsyncMock(return_value=[
                    {"host": "192.168.1.40", "port": 8000, "name": "", "hardware": "", "via": "scan"}])), \
                mock.patch.object(setup_tools, "probe_onvif", side_effect=fake_probe({"192.168.1.40": ("admin", "pw")})):
            return setup_tools.relocate(cam, set(), scan=scan)

    def test_ersatzsuche_findet_kamera_ohne_discovery(self) -> None:
        self.assertEqual(self.run_relocate(scan=True), {"ip": "192.168.1.40", "port": 8000, "model": "IPCamera"})

    def test_ohne_ersatzsuche_nur_discovery(self) -> None:
        self.assertIsNone(self.run_relocate(scan=False))

    def test_netz_wird_nicht_minuetlich_abgesucht(self) -> None:
        t = [0.0]
        a = autosetup.AutoRelocate(clock=lambda: t[0])
        self.assertTrue(a.want_scan("cam1"))
        t[0] = 120
        self.assertFalse(a.want_scan("cam1"))
        t[0] = 120 + autosetup.AutoRelocate.SCAN_EVERY
        self.assertTrue(a.want_scan("cam1"))
        a.update("cam1", True)                                       # wieder erreichbar → nächstes Mal gleich absuchen
        self.assertTrue(a.want_scan("cam1"))


class TestAutoRelocate(unittest.TestCase):
    def test_timing(self) -> None:
        t = [0.0]
        a = autosetup.AutoRelocate(clock=lambda: t[0])
        self.assertFalse(a.update("cam1", False))                    # gerade erst ausgefallen
        t[0] = a.AFTER
        self.assertTrue(a.update("cam1", False))                     # lange genug weg → suchen
        t[0] += 5
        self.assertFalse(a.update("cam1", False))                    # höchstens einmal pro Minute
        t[0] += a.EVERY
        self.assertTrue(a.update("cam1", False))
        self.assertFalse(a.update("cam1", True))                     # wieder da → zurückgesetzt
        t[0] += 1
        self.assertFalse(a.update("cam1", False))
        a.forget([])
        self.assertEqual(a.dead_since, {})

    def test_context_moves_camera(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            ctx = HubContext(load_settings(), Path(d))
            cam = Camera(id="cam1", name="Totale", kind="onvif", ip="10.0.0.5", onvif_port=8000, user="admin",
                         password="admin", rtsp_live="rtsp://admin:admin@10.0.0.5:5543/a",
                         rtsp_record="rtsp://admin:admin@10.0.0.5:5543/b", info={"serial": "SN-1"})
            ctx.store.upsert(cam)
            with mock.patch.object(setup_tools, "relocate", return_value={"ip": "10.0.0.77", "port": 8000}), \
                    mock.patch.object(ctx, "apply_cameras", mock.AsyncMock()) as apply:
                asyncio.run(ctx.relocate_auto(cam))
            self.assertEqual((cam.ip, cam.rtsp_live, cam.rtsp_record),
                             ("10.0.0.77", "rtsp://admin:admin@10.0.0.77:5543/a", "rtsp://admin:admin@10.0.0.77:5543/b"))
            apply.assert_awaited_once()
            self.assertIn("von selbst wiedergefunden unter 10.0.0.77", ctx.events.items[-1]["text"])
            # nichts gefunden oder Suche scheitert: Kamera bleibt, kein Absturz
            with mock.patch.object(setup_tools, "relocate", side_effect=OSError("kein Netz")):
                asyncio.run(ctx.relocate_auto(cam))
            self.assertEqual(cam.ip, "10.0.0.77")


class TestApi(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        self.c = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))
        self.calls: list[tuple[str, str, str]] = []
        found = [{"host": "10.0.0.5", "port": 8000, "name": "IPCAM", "hardware": "C1"},
                 {"host": "10.0.0.6", "port": 80, "name": "Fremd", "hardware": ""},
                 {"host": "10.0.0.9", "port": 80, "name": "Tot", "hardware": ""}]
        self.patches = [
            mock.patch.object(camlib, "discover", side_effect=lambda: [dict(f) for f in found]),
            mock.patch.object(camlib, "probe_onvif", side_effect=fake_probe(
                {"10.0.0.5": ("admin", "admin"), "10.0.0.6": ("chef", "x"), "10.0.0.7": ("admin", "admin")}, self.calls)),
            # Ersatzsuche ohne echtes Netz: findet eine Kamera, die nicht auf WS-Discovery antwortet
            mock.patch.object(autosetup, "lan_networks", return_value=[("10.0.0.2", 24)]),
            mock.patch.object(autosetup, "scan_onvif", mock.AsyncMock(return_value=[
                {"host": "10.0.0.7", "port": 8000, "name": "", "hardware": "", "via": "scan"},
                {"host": "10.0.0.5", "port": 8000, "name": "", "hardware": "", "via": "scan"}])),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self) -> None:
        for p in self.patches:
            p.stop()
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def test_plain_discover_tries_no_passwords(self) -> None:
        r = self.c.get("/api/cameras/discover")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.calls, [])                             # ohne Knopfdruck keine Anmeldeversuche …
        self.assertNotIn("login", r.json()[0])
        autosetup.scan_onvif.assert_not_called()                     # … und keine Ersatzsuche

    def test_fallback_scan_finds_camera_without_ws_discovery(self) -> None:
        hits = self.c.get("/api/cameras/discover?login=1").json()
        self.assertEqual([d["host"] for d in hits], ["10.0.0.5", "10.0.0.6", "10.0.0.9", "10.0.0.7"])  # ohne Doppelte
        scan = next(d for d in hits if d["host"] == "10.0.0.7")
        self.assertEqual((scan["via"], scan["login"], scan["user"]), ("scan", "ok", "admin"))

    def test_discover_with_login_and_one_click_add(self) -> None:
        hits = {d["host"]: d for d in self.c.get("/api/cameras/discover?login=1").json()}
        ok = hits["10.0.0.5"]
        self.assertEqual((ok["login"], ok["user"], ok["source"], ok["model"], ok["record"]),
                         ("ok", "admin", "werk", "IPCamera", "2304×1296"))
        self.assertNotIn("password", ok)                              # Passwort bleibt im Hub
        self.assertEqual(hits["10.0.0.6"]["login"], "login")
        self.assertEqual(hits["10.0.0.9"]["login"], "error")
        self.assertNotIn("admin", [h.get("password") for h in hits.values()])

        r = self.c.post("/api/cameras", json={"kind": "onvif", "name": "Totale", "ip": "10.0.0.5", "port": 8000,
                                              "user": "admin", "auto": True})
        self.assertEqual(r.status_code, 200, r.text)
        cam = r.json()
        self.assertEqual((cam["ip"], cam["onvif_port"], cam["user"]), ("10.0.0.5", 8000, "admin"))
        self.assertNotIn("admin:admin", str(cam))                    # öffentliche Sicht ohne Zugangsdaten

        # schon eingerichtet: keine weiteren Anmeldeversuche an dieser Kamera
        self.calls.clear()
        hits = {d["host"]: d for d in self.c.get("/api/cameras/discover?login=1").json()}
        self.assertTrue(hits["10.0.0.5"]["known"])
        self.assertNotIn("10.0.0.5", [c[0] for c in self.calls])

    def test_auto_without_search_uses_given_credentials(self) -> None:
        r = self.c.post("/api/cameras/probe", json={"ip": "10.0.0.5", "port": 8000, "user": "admin", "auto": True})
        self.assertEqual(r.status_code, 502)                          # nichts gesucht → leeres Passwort → abgelehnt
        self.c.get("/api/cameras/discover?login=1")
        r = self.c.post("/api/cameras/probe", json={"ip": "10.0.0.5", "port": 8000, "user": "admin", "auto": True})
        self.assertEqual(r.status_code, 200, r.text)
        # anderer Benutzer eingetragen: Zugangsdaten aus der Suche gelten nicht
        r = self.c.post("/api/cameras/probe", json={"ip": "10.0.0.5", "port": 8000, "user": "chef", "auto": True})
        self.assertEqual(r.status_code, 502)

    def test_zugangsdaten_bleiben_gemerkt_nach_loeschen(self) -> None:
        r = self.c.post("/api/cameras", json={"kind": "onvif", "name": "Chef", "ip": "10.0.0.6", "port": 80,
                                              "user": "chef", "password": "x"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertTrue((Path(self.tmp.name) / "camera_logins.json").exists())
        self.assertEqual(self.c.delete(f"/api/cameras/{r.json()['id']}").status_code, 200)
        hits = {d["host"]: d for d in self.c.get("/api/cameras/discover?login=1").json()}
        self.assertEqual((hits["10.0.0.6"]["login"], hits["10.0.0.6"]["source"]), ("ok", "bekannt"))


if __name__ == "__main__":
    unittest.main()
