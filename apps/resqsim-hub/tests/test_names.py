"""Netz-Mikrofon mit Rechnernamen: der Hub löst den Namen selbst auf und gibt MediaMTX die IP-Adresse.

Anlass (Fehler): Am Trainings-Router ohne Internet blieb das Funkmikrofon am Raspberry Pi stumm – MediaMTX meldete
„lookup resqsim-av-pi.local: no such host“, obwohl der Pi lief; mit Internet am selben Router ging es. Jetzt bekommt
MediaMTX die Adresse, und ist der Name gerade nicht auffindbar, die zuletzt gefundene (auch nach einem Neustart).

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest tests.test_names -v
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
from resqsim_hub import names as nameslib
from resqsim_hub.cameras import Camera
from resqsim_hub.context import HubContext
from resqsim_hub.media import MediaServer
from resqsim_hub.names import NameCache, name_of
from resqsim_hub.settings import load_settings

PI = "rtsp://resqsim-av-pi.local:8554/mic1"


class Lookup:
    """Namensauflösung zum Umschalten: online (Name → IP) bzw. offline (nichts gefunden)."""

    def __init__(self, ip: str | None) -> None:
        self.ip = ip
        self.calls: list[str] = []

    def __call__(self, host: str) -> str | None:
        self.calls.append(host)
        return self.ip


def mic_source(d: str, cache: NameCache) -> str:
    m = MediaServer(load_settings(), Path(d))
    m.write_config([Camera(id="mic1", kind="mic", rtsp_live=PI)], cache)
    return json.loads((Path(d) / "mediamtx.json").read_text(encoding="utf-8"))["paths"]["mic1"]["source"]


class TestNameCache(unittest.TestCase):
    def test_name_der_adresse(self) -> None:
        self.assertEqual(name_of(PI), "resqsim-av-pi.local")
        self.assertEqual(name_of("rtsp://RESQSIM-AV-PI.local:8554/mic1"), "resqsim-av-pi.local")
        self.assertIsNone(name_of("rtsp://192.168.1.36:8554/mic1"))       # IP-Adresse: nichts nachzuschlagen
        self.assertIsNone(name_of("rtsp://[fe80::1]:8554/mic1"))
        self.assertIsNone(name_of(""))

    def test_offline_bleibt_die_zuletzt_bekannte_adresse(self) -> None:
        """Der Fehler: mit Internet gefunden, offline nicht mehr – MediaMTX muss die Adresse trotzdem behalten."""
        with tempfile.TemporaryDirectory() as d:
            look = Lookup("192.168.1.36")
            cache = NameCache(Path(d) / "names.json", look)
            self.assertTrue(cache.refresh(["resqsim-av-pi.local"]))
            self.assertEqual(mic_source(d, cache), "rtsp://192.168.1.36:8554/mic1")
            look.ip = None                                                # Router ohne Internet
            self.assertTrue(cache.refresh(["resqsim-av-pi.local"]))       # Zustand ok → cached
            self.assertEqual(cache.info(PI), {"name": "resqsim-av-pi.local", "ip": "192.168.1.36", "state": "cached"})
            self.assertEqual(mic_source(d, cache), "rtsp://192.168.1.36:8554/mic1")
            self.assertFalse(cache.refresh(["resqsim-av-pi.local"]))      # unverändert: nichts neu einzurichten

    def test_adresse_uebersteht_neustart(self) -> None:
        """Hub offline neu gestartet: die Adresse aus data/names.json gilt, bevor überhaupt nachgeschlagen wurde."""
        with tempfile.TemporaryDirectory() as d:
            NameCache(Path(d) / "names.json", Lookup("192.168.1.36")).refresh(["resqsim-av-pi.local"])
            again = NameCache(Path(d) / "names.json", Lookup(None))
            self.assertEqual(mic_source(d, again), "rtsp://192.168.1.36:8554/mic1")

    def test_neue_adresse_wird_uebernommen(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            look = Lookup("192.168.1.36")
            cache = NameCache(Path(d) / "names.json", look)
            cache.refresh(["resqsim-av-pi.local"])
            look.ip = "192.168.1.40"                                      # DHCP: neue Adresse
            self.assertTrue(cache.refresh(["resqsim-av-pi.local"]))
            self.assertEqual(mic_source(d, cache), "rtsp://192.168.1.40:8554/mic1")

    def test_nie_gefunden(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            cache = NameCache(Path(d) / "names.json", Lookup(None))
            cache.refresh(["resqsim-av-pi.local"])
            self.assertEqual(cache.info(PI)["state"], "unknown")
            self.assertEqual(mic_source(d, cache), PI)                    # unverändert – MediaMTX versucht es selbst

    def test_zugangsdaten_und_port_bleiben(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            cache = NameCache(Path(d) / "names.json", Lookup("192.168.1.36"))
            cache.refresh(["pi.local"])
            self.assertEqual(cache.url_for("rtsp://ton:geheim@pi.local:8554/mic1?x=1"),
                             "rtsp://ton:geheim@192.168.1.36:8554/mic1?x=1")


class TestHub(unittest.TestCase):
    """Hub: Speichern schlägt den Namen gleich nach; Zustand für die Zentrale; Ereignis beim Wechsel auf „zuletzt bekannt“."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self._data = appmod.DATA_DIR
        appmod.DATA_DIR = Path(self.tmp.name)
        self.look = Lookup("192.168.1.36")
        self.patch = mock.patch.object(nameslib, "_lookup", self.look)
        self.patch.start()

    def tearDown(self) -> None:
        self.patch.stop()
        appmod.DATA_DIR = self._data
        self.tmp.cleanup()

    def test_speichern_gibt_mediamtx_die_adresse(self) -> None:
        c = TestClient(appmod.create_app(load_settings()), client=("127.0.0.1", 1))
        r = c.post("/api/cameras", json={"kind": "mic", "source": "net", "rtsp_live": PI, "name": "Funk Pi"})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["rtsp_live"], PI)                       # gespeichert bleibt der Name
        self.assertIn("resqsim-av-pi.local", self.look.calls)
        paths = json.loads((Path(self.tmp.name) / "mediamtx.json").read_text(encoding="utf-8"))["paths"]
        self.assertEqual(paths["mic1"]["source"], "rtsp://192.168.1.36:8554/mic1")
        st = c.get("/api/info").json()["names"]
        self.assertEqual(st["mic1"], {"name": "resqsim-av-pi.local", "ip": "192.168.1.36", "state": "ok"})

    def test_offline_meldet_zuletzt_bekannte_adresse(self) -> None:
        async def run() -> HubContext:
            ctx = HubContext(load_settings(), Path(self.tmp.name))
            ctx.store.upsert(Camera(id="mic1", name="Funk Pi", kind="mic", rtsp_live=PI))
            await ctx.refresh_names()
            self.look.ip = None
            await ctx.refresh_names()
            return ctx
        ctx = asyncio.run(run())
        self.assertEqual(ctx.hub.status["names"]["mic1"]["state"], "cached")
        texts = [e["text"] for e in ctx.events.list()]
        self.assertTrue(any("zuletzt bekannte Adresse 192.168.1.36" in t for t in texts), texts)
        paths = json.loads((Path(self.tmp.name) / "mediamtx.json").read_text(encoding="utf-8"))["paths"]
        self.assertEqual(paths["mic1"]["source"], "rtsp://192.168.1.36:8554/mic1")


if __name__ == "__main__":
    unittest.main()
