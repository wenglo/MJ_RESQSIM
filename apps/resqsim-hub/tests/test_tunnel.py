"""Öffentlicher Zugang: eine Adresse ohne DNS-Eintrag wird nicht weitergegeben, sondern durch eine neue ersetzt.

Anlass: Cloudflare legte einen Quick Tunnel nur halb an (cloudflared verbunden, Adresse NXDOMAIN, über die Edge 530).
Der Hub wartete 2 Minuten und gab die tote Adresse dann trotzdem an die Zentrale weiter.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from resqsim_hub import tunnel as tmod
from resqsim_hub.tunnel import DNS_TRIES, Tunnel

URL = "https://towers-rejected-jonathan-therapy.trycloudflare.com"


class FakeProc:
    def __init__(self) -> None:
        self.returncode: int | None = None
        self.terminated = 0

    def terminate(self) -> None:
        self.terminated += 1


class TestTunnelDns(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.calls: list[tuple[str | None, str | None]] = []

        async def on_url(url: str | None, error: str | None) -> None:
            self.calls.append((url, error))

        self.t = Tunnel(None, 8000, Path(self.tmp.name), on_url)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def announce(self, resolvable: bool) -> FakeProc:
        proc = FakeProc()
        self.t.proc = proc  # type: ignore[assignment]

        async def fake_wait(url: str, max_s: float = 0) -> bool:
            return resolvable

        with mock.patch.object(tmod, "wait_resolvable", fake_wait):
            asyncio.run(self.t._announce(URL, proc))  # type: ignore[arg-type]
        return proc

    def test_adresse_ohne_dns_wird_ersetzt_nicht_weitergegeben(self) -> None:
        proc = self.announce(False)
        self.assertEqual(proc.terminated, 1, "neuer Tunnel (neue Adresse) angefordert")
        self.assertIsNone(self.t.url)
        self.assertFalse(any(u for u, _ in self.calls), "tote Adresse nicht an die Zentrale")
        self.assertFalse((Path(self.tmp.name) / "public-url.txt").exists())
        self.assertIn("neuer Versuch", self.t._note or "")

    def test_nach_allen_versuchen_klarer_fehler(self) -> None:
        for _ in range(DNS_TRIES - 1):
            self.announce(False)
        proc = self.announce(False)
        self.assertEqual(proc.terminated, 0, "kein endloses Neustarten")
        url, error = self.calls[-1]
        self.assertIsNone(url)
        self.assertIn("Cloudflare", error or "")
        self.assertIsNone(self.t.url)

    def test_adresse_mit_dns_wird_weitergegeben_und_zaehler_zurueckgesetzt(self) -> None:
        self.announce(False)
        proc = self.announce(True)
        self.assertEqual(proc.terminated, 0)
        self.assertEqual(self.t.url, URL)
        self.assertEqual(self.calls[-1], (URL, None))
        self.assertEqual(self.t._dns_fails, 0)
        self.assertEqual((Path(self.tmp.name) / "public-url.txt").read_text(encoding="utf-8"), URL)


if __name__ == "__main__":
    unittest.main()
