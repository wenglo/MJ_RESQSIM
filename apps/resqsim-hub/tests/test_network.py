"""Netzwerk-Auswertung der Zentrale (network.py): netsh, arp und ping auswerten, Netz-Zuordnung und Hinweise."""
from __future__ import annotations

import unittest

from resqsim_hub.network import hints, net_label, parse_arp, parse_netsh_wlan, parse_ping, private_mac, same_net

NETSH_DE = """
Es ist 1 Schnittstelle auf dem System vorhanden:

    Name                   : WLAN
    Beschreibung           : Intel(R) Wi-Fi 6 AX201 160MHz
    Status                 : Verbunden
    SSID                   : RESQSIM-5G
    AP BSSID               : a4:2b:b0:11:22:33
    Bereich                : 5 GHz
    Funktyp                : 802.11ax
    Kanal                  : 36
    Empfangsrate (MBit/s)  : 1201
    Übertragungsrate (MBit/s) : 960
    Signal                 : 87 %
    Rssi                   : -48
"""

NETSH_EN_OLD = """
    Name                   : Wi-Fi
    State                  : connected
    SSID                   : Gasthaus
    BSSID                  : 00:11:22:33:44:55
    Radio type             : 802.11n
    Channel                : 6
    Receive rate (Mbps)    : 72.2
    Transmit rate (Mbps)   : 72,2
    Signal                 : 31%
"""

NETSH_DISCONNECTED = """
    Name                   : WLAN
    Status                 : Getrennt
    SSID                   : AltesNetz
"""

ARP = """
Schnittstelle: 192.168.0.23 --- 0x7
  Internetadresse       Physische Adresse     Typ
  192.168.0.1           a4-2b-b0-11-22-33     dynamisch
  192.168.0.50          ce-11-22-33-44-55     dynamisch
  192.168.0.255         ff-ff-ff-ff-ff-ff     statisch
  224.0.0.22            01-00-5e-00-00-16     statisch

Schnittstelle: 172.20.0.1 --- 0x12
  Internetadresse       Physische Adresse     Typ
  172.20.0.9            00-15-5d-00-00-09     dynamisch
"""


class TestNetsh(unittest.TestCase):
    def test_german(self) -> None:
        w = parse_netsh_wlan(NETSH_DE)
        assert w is not None
        self.assertEqual((w["ssid"], w["bssid"], w["band"], w["channel"]), ("RESQSIM-5G", "a4:2b:b0:11:22:33", "5", 36))
        self.assertEqual((w["signal"], w["rssi"], w["rx_mbps"], w["tx_mbps"]), (87, -48, 1201.0, 960.0))

    def test_english_without_band_guesses_from_channel(self) -> None:
        w = parse_netsh_wlan(NETSH_EN_OLD)
        assert w is not None
        self.assertEqual((w["ssid"], w["band"], w["channel"], w["signal"]), ("Gasthaus", "2.4", 6, 31))
        self.assertEqual((w["rx_mbps"], w["tx_mbps"]), (72.2, 72.2))  # Komma und Punkt als Dezimaltrennzeichen

    def test_not_connected(self) -> None:
        self.assertIsNone(parse_netsh_wlan(NETSH_DISCONNECTED))
        self.assertIsNone(parse_netsh_wlan(""))


class TestArpPing(unittest.TestCase):
    def test_arp_only_own_interface_without_broadcast(self) -> None:
        self.assertEqual(parse_arp(ARP, "192.168.0.23"), [
            {"ip": "192.168.0.1", "mac": "a4:2b:b0:11:22:33"},
            {"ip": "192.168.0.50", "mac": "ce:11:22:33:44:55"},
        ])
        self.assertEqual(len(parse_arp(ARP, None)), 3)  # ohne eigene Adresse: alle Schnittstellen

    def test_private_mac(self) -> None:
        self.assertTrue(private_mac("ce:11:22:33:44:55"))   # Bit „lokal vergeben“ gesetzt
        self.assertFalse(private_mac("a4:2b:b0:11:22:33"))
        self.assertFalse(private_mac("zz:00"))

    def test_ping(self) -> None:
        self.assertEqual(parse_ping("Antwort von 192.168.0.1: Bytes=32 Zeit=3ms TTL=64"), 3.0)
        self.assertEqual(parse_ping("Reply from 192.168.0.1: bytes=32 time<1ms TTL=64"), 1.0)
        self.assertIsNone(parse_ping("Zeitüberschreitung der Anforderung."))
        self.assertIsNone(parse_ping("Antwort von 192.168.0.23: Zielhost nicht erreichbar."))


class TestNetHints(unittest.TestCase):
    def test_same_net_and_label(self) -> None:
        self.assertTrue(same_net("192.168.0.80", "192.168.0.23", 24))
        self.assertFalse(same_net("192.168.1.80", "192.168.0.23", 24))
        self.assertTrue(same_net("10.9.9.9", None, None))      # ohne Netzmaske keine Falschmeldung
        self.assertEqual(net_label("192.168.0.23", 24), "192.168.0.x")
        self.assertEqual(net_label("10.0.4.2", 16), "10.0.0.0/16")
        self.assertEqual(net_label(None, None), "?")

    def test_hints(self) -> None:
        self.assertEqual([h["text"] for h in hints(None, None, None, False)], ["Kein Router gefunden"])
        link = {"type": "wlan", "ip": "192.168.0.23", "prefix": 24}
        wlan = {"band": "2.4", "signal": 20}
        gw = {"samples": 5, "avg_ms": 45.0, "loss_pct": 0, "jitter_ms": 3}
        out = hints(link, wlan, gw, True, [{"id": "cam1", "kind": "camera", "name": "Kamera Bett",
                                               "host": "192.168.1.80", "home": ""}])
        levels = {h["text"].split(" (")[0]: h["level"] for h in out}
        self.assertEqual(levels["Router antwortet langsam"], "warn")
        self.assertEqual([h["id"] for h in out], ["slow", "foreign", "band24", "signal", "wlan"])
        self.assertEqual(levels["Anderes Netz als beim Einrichten: Kamera „Kamera Bett“"], "bad")
        self.assertEqual(levels["Laptop im 2,4-GHz-Band"], "warn")
        self.assertEqual(levels["Schwaches WLAN-Signal"], "bad")          # unter 25 %
        self.assertEqual(levels["Laptop per WLAN verbunden"], "info")
        self.assertIn("192.168.0.x", next(h["fix"] for h in out if "Anderes Netz" in h["text"]))
        # Kabel, Router schnell: keine Hinweise
        self.assertEqual(hints({"type": "lan", "ip": "192.168.0.23", "prefix": 24}, None,
                               {"samples": 5, "avg_ms": 2.0, "loss_pct": 0, "jitter_ms": 1}, True), [])
        self.assertEqual(hints(link, None, {"samples": 3, "avg_ms": None, "loss_pct": 100, "jitter_ms": None}, False)[0]["text"],
                         "Router antwortet nicht")


if __name__ == "__main__":
    unittest.main()
