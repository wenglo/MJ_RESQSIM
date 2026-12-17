"""Steuerung (relay.py): es steuert immer nur EIN Instruktor-Gerät; übernehmen nur mit PIN, die Zentrale kann entziehen.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from unittest import mock

from fastapi.testclient import TestClient

from resqsim_hub import access
from resqsim_hub import app as appmod
from resqsim_hub import recorder as recmod
from resqsim_hub import relay as relaymod
from resqsim_hub.settings import load_settings

LAPTOP = ("127.0.0.1", 50000)
A, B, C = "geraet-a-1234", "geraet-b-1234", "geraet-c-1234"


def recv(ws: Any, key: str, until: Any = None) -> Any:
    """Nächste Nachricht mit diesem Schlüssel (Lebenszeichen und anderes überspringen); until: erst die passende."""
    for _ in range(50):
        m = json.loads(ws.receive_text())
        if key in m and (until is None or until(m[key])):
            return m[key]
    raise AssertionError(f"keine Nachricht „{key}“")


class TestControl(unittest.TestCase):
    def setUp(self) -> None:
        # jede Prüfung mit eigener App: die Steuerung ist Zustand des Relays
        self.tmp = tempfile.TemporaryDirectory()
        self._data, self._grace = appmod.DATA_DIR, relaymod.CONTROL_GRACE_S
        appmod.DATA_DIR = Path(self.tmp.name)
        relaymod.CONTROL_GRACE_S = 0.3
        self.app = appmod.create_app(load_settings())
        d = json.loads((Path(self.tmp.name) / "session.json").read_text())
        self.tokens, self.pin = d["tokens"], d["pin"]
        self.n = 0

    def tearDown(self) -> None:
        appmod.DATA_DIR, relaymod.CONTROL_GRACE_S = self._data, self._grace
        self.tmp.cleanup()

    def client(self, role: str | None = "instructor", addr: tuple[str, int] | None = None) -> TestClient:
        self.n += 1
        c = TestClient(self.app, client=addr or (f"192.168.77.{50 + self.n}", 1), follow_redirects=False)
        if role:
            c.cookies.set(access.AUTH_COOKIE, self.tokens[role])
        return c

    def instructor(self, c: TestClient, cid: str) -> Any:
        ws = c.websocket_connect("/sim").__enter__()
        ws.send_text(json.dumps({"hello": "instructor", "id": cid}))
        return ws

    def test_first_controls_second_watches(self) -> None:
        with self.client("monitor").websocket_connect("/sim") as dev:
            dev.send_text(json.dumps({"hello": "device"}))
            a = self.instructor(self.client(), A)
            self.assertTrue(recv(a, "control")["mine"])
            b = self.instructor(self.client(), B)
            ctl = recv(b, "control")
            self.assertFalse(ctl["mine"])
            self.assertEqual(ctl["by"]["device"], "unbekannt")
            # zuschauendes Gerät: Befehl wird abgewiesen, nicht weitergegeben
            b.send_text(json.dumps({"cmd": {"t": "paper", "v": False}}))
            self.assertTrue(recv(b, "control")["rejected"])
            # Bildschirmspiegel anfordern darf es (ändert nichts)
            b.send_text(json.dumps({"cmd": {"t": "mirror"}}))
            self.assertEqual(recv(dev, "cmd"), {"t": "mirror"})
            a.send_text(json.dumps({"cmd": {"t": "paper", "v": True}}))
            self.assertEqual(recv(dev, "cmd"), {"t": "paper", "v": True})  # der abgewiesene kam nie an
            a.close(); b.close()

    def test_takeover_needs_pin(self) -> None:
        a = self.instructor(self.client(), A)
        recv(a, "control")
        b = self.instructor(self.client(), B)
        recv(b, "control")
        b.send_text(json.dumps({"takeover": {"pin": "000000" if self.pin != "000000" else "111111"}}))
        r = recv(b, "takeover")
        self.assertFalse(r["ok"])
        self.assertIn("PIN falsch", r["error"])
        b.send_text(json.dumps({"takeover": {"pin": self.pin}}))
        self.assertTrue(recv(b, "control")["mine"])
        self.assertEqual(recv(b, "takeover"), {"ok": True})
        old = recv(a, "control", lambda c: not c["mine"])
        self.assertTrue(old["taken"])  # das bisherige Gerät erfährt, dass übernommen wurde
        a.close(); b.close()

    def test_takeover_rate_limited(self) -> None:
        a = self.instructor(self.client(), A)
        recv(a, "control")
        b = self.instructor(self.client(), B)
        recv(b, "control")
        for _ in range(access.PIN_TRIES):
            b.send_text(json.dumps({"takeover": {"pin": "x"}}))
            recv(b, "takeover")
        b.send_text(json.dumps({"takeover": {"pin": self.pin}}))
        self.assertIn("warten", recv(b, "takeover")["error"])
        a.close(); b.close()

    def test_laptop_takes_over_without_pin(self) -> None:
        a = self.instructor(self.client(), A)
        recv(a, "control")
        lap = self.instructor(self.client(None, LAPTOP), C)
        self.assertFalse(recv(lap, "control")["mine"])
        lap.send_text(json.dumps({"takeover": {}}))
        self.assertEqual(recv(lap, "takeover"), {"ok": True})
        a.close(); lap.close()

    def test_rest_only_from_controller(self) -> None:
        ca, cb = self.client(), self.client()
        a = self.instructor(ca, A)
        recv(a, "control")
        b = self.instructor(cb, B)
        recv(b, "control")
        self.assertEqual(ca.post("/api/stage", json={"banner": ""}, headers={"x-resqsim-client": A}).status_code, 200)
        r = cb.post("/api/stage", json={"banner": "x"}, headers={"x-resqsim-client": B})
        self.assertEqual(r.status_code, 403)
        self.assertIn("anderen Instruktor-Gerät", r.json()["detail"])
        self.assertEqual(cb.get("/api/recordings").status_code, 200)  # lesen geht immer
        self.assertEqual(self.client(None, LAPTOP).post("/api/stage", json={"banner": ""}).status_code, 200)  # Zentrale
        a.close(); b.close()

    def test_center_releases(self) -> None:
        a = self.instructor(self.client(), A)
        recv(a, "control")
        b = self.instructor(self.client(), B)
        recv(b, "control")
        lap = self.client(None, LAPTOP)
        self.assertEqual(self.client().post("/api/control/release").status_code, 403)  # nur die Zentrale
        self.assertEqual(lap.post("/api/control/release").status_code, 200)
        self.assertTrue(recv(a, "control", lambda c: not c["mine"])["taken"])
        recv(b, "control", lambda c: c["by"] is None)  # frei
        b.send_text(json.dumps({"takeover": {}}))  # frei: ohne PIN
        self.assertEqual(recv(b, "takeover"), {"ok": True})
        self.assertEqual(lap.get("/api/info").json()["control"]["device"], "unbekannt")
        self.assertEqual(lap.post("/api/control/release").status_code, 200)
        self.assertEqual(lap.post("/api/control/release").status_code, 409)
        a.close(); b.close()

    def test_grace_after_disconnect(self) -> None:
        ca = self.client()
        a = self.instructor(ca, A)
        recv(a, "control")
        a.close()
        # neu geladen (gleiche Kennung) innerhalb der Schonfrist: steuert weiter
        a = self.instructor(ca, A)
        self.assertTrue(recv(a, "control")["mine"])
        a.close()
        b = self.instructor(self.client(), B)
        self.assertFalse(recv(b, "control")["mine"])  # noch reserviert
        time.sleep(relaymod.CONTROL_GRACE_S + 0.3)
        recv(b, "control", lambda c: c["by"] is None)  # Schonfrist vorbei: frei
        c = self.instructor(self.client(), C)
        self.assertTrue(recv(c, "control")["mine"])  # nächstes Gerät übernimmt automatisch
        b.close(); c.close()

    def test_snapshot_error_keeps_device_connected(self) -> None:
        """Scheitert die Übernahme in die Aufnahme (z. B. Platte voll), bleibt das Gerät verbunden und der Instruktor
        bekommt weiter jeden Zustand."""
        with mock.patch.object(recmod.Recorder, "ingest_snapshot", side_effect=OSError("Platte voll")):
            self.app = appmod.create_app(load_settings())
            d = json.loads((Path(self.tmp.name) / "session.json").read_text())
            self.tokens = d["tokens"]
            a = self.instructor(self.client(), A)
            pool = ThreadPoolExecutor(1)
            self.addCleanup(pool.shutdown, wait=False, cancel_futures=True)
            with self.client("monitor").websocket_connect("/sim") as dev:
                dev.send_text(json.dumps({"hello": "device"}))
                for n in (1, 2):
                    dev.send_text(json.dumps({"snapshot": {"n": n, "events": []}}))
                    got = pool.submit(recv, a, "snapshot", lambda x, n=n: x.get("n") == n)
                    self.assertEqual(got.result(timeout=5)["n"], n)   # ohne Absicherung: Gerät getrennt, nichts kommt
            a.close()


if __name__ == "__main__":
    unittest.main()
