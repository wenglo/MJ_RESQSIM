"""Öffentlicher Zugang: eine Adresse ohne DNS-Eintrag wird nicht weitergegeben, sondern durch eine neue ersetzt.

Anlass: Cloudflare legte einen Quick Tunnel nur halb an (cloudflared verbunden, Adresse NXDOMAIN, über die Edge 530).
Der Hub wartete 2 Minuten und gab die tote Adresse dann trotzdem an die Zentrale weiter.

Ausführen:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import asyncio
import struct
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from resqsim_hub import tunnel as tmod
from resqsim_hub.tunnel import DNS_TRIES, Tunnel, dns_exists, dns_query, wait_resolvable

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


def answer(tid: int, rcode: int, ancount: int, qr: bool = True) -> bytes:
    return struct.pack(">HHHHHH", tid, (0x8000 if qr else 0) | 0x0400 | rcode, 1, ancount, 0, 0)


class FakeResp:
    def __init__(self, data: dict) -> None:
        self.status_code = 200
        self._data = data

    def json(self) -> dict:
        return self._data


class TestDnsPruefung(unittest.TestCase):
    """Anlass: Die Prüfung fragte sofort bei 1.1.1.1 – das „gibt es nicht“ blieb dort 60 s gemerkt, so lange wie das Zeitfenster;
    jede neue Adresse galt als gescheitert, obwohl sie nach < 40 s stand."""

    def setUp(self) -> None:
        self.slept: list[float] = []
        real_sleep = asyncio.sleep

        async def fake_sleep(s: float) -> None:
            self.slept.append(s)
            await real_sleep(0)

        p = mock.patch.object(tmod.asyncio, "sleep", fake_sleep)
        p.start()
        self.addCleanup(p.stop)

    def test_anfrage_an_zustaendigen_nameserver(self) -> None:
        q = dns_query("a-b.trycloudflare.com", 0x1234)
        self.assertEqual(q[:12], struct.pack(">HHHHHH", 0x1234, 0, 1, 0, 0, 0))  # ohne Rekursion, eine Frage
        self.assertEqual(q[12:], b"\x03a-b\x0dtrycloudflare\x03com\x00" + struct.pack(">HH", 1, 1))

    def test_antwort_auswerten(self) -> None:
        self.assertIs(dns_exists(answer(7, 0, 2), 7), True)
        self.assertIs(dns_exists(answer(7, 3, 0), 7), False)       # NXDOMAIN
        self.assertIs(dns_exists(answer(7, 0, 0), 7), False)       # Name da, aber kein A-Eintrag
        self.assertIsNone(dns_exists(answer(8, 0, 2), 7))          # andere Anfrage
        self.assertIsNone(dns_exists(answer(7, 0, 2, qr=False), 7))
        self.assertIsNone(dns_exists(answer(7, 2, 0), 7))          # SERVFAIL
        self.assertIsNone(dns_exists(b"kurz", 7))

    def test_zustaendiger_nameserver_meldet_adresse_sobald_sie_steht(self) -> None:
        replies = iter([False, False, True])

        async def ips(cl: object, zone: str) -> list[str]:
            self.assertEqual(zone, "trycloudflare.com")
            return ["192.0.2.1"]

        with mock.patch.object(tmod, "_authoritative_ips", ips), \
                mock.patch.object(tmod, "_ask_authoritative", lambda host, ips: next(replies)):
            self.assertTrue(asyncio.run(wait_resolvable(URL)))
        self.assertLess(sum(self.slept), 10)

    def test_rueckfall_fragt_erst_nach_ablauf_der_merkzeit_wieder(self) -> None:
        nx = {"Status": 3, "Authority": [{"type": 6, "TTL": 60}]}
        ok = {"Status": 0, "Answer": [{"type": 1, "data": "104.16.230.132"}]}
        replies = iter([nx, ok])
        asked: list[float] = []

        class FakeClient:
            def __init__(self, **kw: object) -> None: ...
            async def __aenter__(self) -> FakeClient: return self
            async def __aexit__(self, *a: object) -> None: ...
            async def get(self, url: str, params: dict, headers: dict) -> FakeResp:
                asked.append(sum(test.slept))
                return FakeResp(next(replies))

        test = self

        async def no_ips(cl: object, zone: str) -> list[str]:
            return []  # UDP 53 gesperrt

        with mock.patch.object(tmod.httpx, "AsyncClient", FakeClient), mock.patch.object(tmod, "_authoritative_ips", no_ips):
            # Zeit läuft nur über das (gefälschte) Schlafen nicht weiter – deshalb großes Fenster
            self.assertTrue(asyncio.run(wait_resolvable(URL, max_s=3600)))
        self.assertEqual(len(asked), 2)
        self.assertGreaterEqual(asked[1] - asked[0], 60, "nach NXDOMAIN erst nach der Merkzeit wieder fragen")


if __name__ == "__main__":
    unittest.main()
