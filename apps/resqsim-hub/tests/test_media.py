"""Medienserver-Konfiguration (media.py)."""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from resqsim_hub.cameras import Camera
from resqsim_hub.media import MediaServer
from resqsim_hub.settings import load_settings


class TestConfig(unittest.TestCase):
    def test_low_latency_hls_and_atomic_write(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            m = MediaServer(load_settings(), Path(d))
            m.write_config([Camera(id="cam1", name="A", kind="browser")])
            m.write_config([Camera(id="cam1", name="A", kind="browser"), Camera(id="cam2", name="B", kind="browser")])
            cfg = json.loads((Path(d) / "mediamtx.json").read_text(encoding="utf-8"))
            self.assertEqual(cfg["hlsVariant"], "lowLatency")
            self.assertEqual(cfg["hlsPartDuration"], "200ms")
            self.assertEqual(set(cfg["paths"]), {"monitor", "cam1", "cam2"})
            self.assertEqual(sorted(x.name for x in Path(d).iterdir()), ["mediamtx.json"])  # keine Reste


if __name__ == "__main__":
    unittest.main()
