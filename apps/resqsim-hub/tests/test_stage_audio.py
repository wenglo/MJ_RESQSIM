"""Ton am Beamer übersteht einen Neustart des Hubs.

Anlass (Fehler): Das Funkmikrofon war fürs Publikum eingeschaltet („monitor,mic1“), nach einem Neustart des Hubs stand
die Auswahl wieder auf „monitor“ – das Mikrofon war am Beamer stumm, ohne dass es jemand bemerkte.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_stage_audio -v
"""
from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from resqsim_hub import app as appmod
from resqsim_hub.relay import HubChannel
from resqsim_hub.settings import load_settings


class TestStageAudio(unittest.TestCase):
    def test_auswahl_bleibt_nach_neustart(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "stage.json"
            asyncio.run(HubChannel(f).set_stage({"audio": "monitor,mic1", "focus": "cam1", "banner": "Szene 2"}))
            again = HubChannel(f)
            self.assertEqual(again.stage["audio"], "monitor,mic1")
            self.assertIsNone(again.stage["focus"])                       # Großbild und Einblendung beginnen neu
            self.assertEqual(again.stage["banner"], "")

    def test_alles_aus_bleibt_aus(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "stage.json"
            asyncio.run(HubChannel(f).set_stage({"audio": None}))
            self.assertIsNone(HubChannel(f).stage["audio"])

    def test_ohne_datei_und_kaputte_datei(self) -> None:
        self.assertEqual(HubChannel().stage["audio"], "monitor")
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "stage.json"
            f.write_text("{kaputt", encoding="utf-8")
            self.assertEqual(HubChannel(f).stage["audio"], "monitor")
            f.write_text('{"audio": 5}', encoding="utf-8")
            self.assertEqual(HubChannel(f).stage["audio"], "monitor")

    def test_ueber_den_hub(self) -> None:
        """Wie in der Zentrale: POST /api/stage, dann neuer Hub mit demselben Datenordner."""
        with tempfile.TemporaryDirectory() as d:
            data = appmod.DATA_DIR
            appmod.DATA_DIR = Path(d)
            try:
                c = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))
                self.assertEqual(c.post("/api/stage", json={"audio": "monitor,mic1"}).status_code, 200)
                c2 = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))
                self.assertEqual(c2.get("/api/info").json()["stage"]["audio"], "monitor,mic1")
            finally:
                appmod.DATA_DIR = data


if __name__ == "__main__":
    unittest.main()
