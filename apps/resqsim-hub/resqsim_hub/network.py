"""Netzwerk für die Zentrale (Stufe 1: funktioniert mit jedem Router, ohne dessen Zugangsdaten).

Liest nur vom Laptop aus:
  - Verbindung des Laptops: Kabel oder WLAN; bei WLAN Name, Band, Kanal, Signal und Datenrate (netsh)
  - Router: Adresse aus der Standardroute, Erreichbarkeit, Antwortzeit und Schwankung (ping.exe, ohne Administratorrechte;
    auf anderen Systemen ersatzweise die Dauer des TCP-Verbindungsaufbaus)
  - Geräte im Netz: ARP-Tabelle des Laptops, zugeordnet zu Kameras und verbundenen Ansichten über ihre IP-Adresse
Daraus entstehen Hinweise mit Abhilfe (z. B. 2,4-GHz-Band, schwaches Signal, Router antwortet langsam).

Alles hier ist auf Windows ausgelegt; auf anderen Systemen bleiben die Werte leer.
"""
from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import itertools
import json
import re
import subprocess
import time
from collections import deque
from collections.abc import Sequence
from typing import Any

_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
IS_WINDOWS = hasattr(subprocess, "CREATE_NO_WINDOW")


def _run(args: list[str], timeout: float = 5) -> str:
    """Konsolenbefehl ausführen; Ausgabe als Text (UTF-8, sonst Konsolen-Codepage)."""
    raw = subprocess.run(args, capture_output=True, timeout=timeout, creationflags=_NO_WINDOW).stdout
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("oem", "replace")


# ───────── WLAN des Laptops (netsh, deutsch und englisch) ─────────

#: Feld → mögliche Bezeichnungen in der netsh-Ausgabe (klein geschrieben, ohne Einheit in Klammern)
_WLAN_KEYS = {
    "state": ("status", "state"),
    "ssid": ("ssid",),
    "bssid": ("ap bssid", "bssid"),
    "band": ("bereich", "band"),
    "channel": ("kanal", "channel"),
    "radio": ("funktyp", "radio type"),
    "rx": ("empfangsrate", "receive rate"),
    "tx": ("übertragungsrate", "transmit rate"),
    "signal": ("signal",),
    "rssi": ("rssi",),
}


def _num(s: str | None) -> float | None:
    if not s:
        return None
    m = re.search(r"-?\d+(?:[.,]\d+)?", s)
    return float(m.group(0).replace(",", ".")) if m else None


def parse_netsh_wlan(text: str) -> dict[str, Any] | None:
    """`netsh wlan show interfaces` → erste verbundene WLAN-Schnittstelle, sonst None."""
    for block in re.split(r"\n\s*\n", text):
        raw: dict[str, str] = {}
        for line in block.splitlines():
            if " : " not in line and not re.search(r"\s:\s", line):
                continue
            k, _, v = line.partition(":")
            key = re.sub(r"\s*\(.*?\)\s*", "", k).strip().lower()
            raw.setdefault(key, v.strip())
        f = {name: next((raw[k] for k in keys if k in raw), None) for name, keys in _WLAN_KEYS.items()}
        if not f["ssid"]:
            continue
        state = (f["state"] or "").lower()
        if state and not state.startswith(("verbunden", "connected")):
            continue
        band = f["band"] or ""
        ch = _num(f["channel"])
        if not band and ch:  # ältere Windows-Versionen nennen kein Band
            band = "2,4 GHz" if ch <= 14 else "5 GHz"
        ghz = "6" if band.startswith("6") else "5" if band.startswith("5") else "2.4" if band.startswith("2") else None
        return {
            "ssid": f["ssid"], "bssid": f["bssid"], "band": ghz, "channel": int(ch) if ch else None,
            "radio": f["radio"], "signal": int(_num(f["signal"]) or 0) if f["signal"] else None,
            "rssi": int(_num(f["rssi"])) if _num(f["rssi"]) is not None else None,
            "rx_mbps": _num(f["rx"]), "tx_mbps": _num(f["tx"]),
        }
    return None


def wlan_info() -> dict[str, Any] | None:
    if not IS_WINDOWS:
        return None
    try:
        return parse_netsh_wlan(_run(["netsh", "wlan", "show", "interfaces"], 4))
    except Exception:
        return None


# ───────── Standardroute: Router-Adresse und Art der Verbindung ─────────

_ROUTE_PS = (
    "$r = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix 0.0.0.0/0 -ErrorAction SilentlyContinue | "
    "Sort-Object { $_.RouteMetric + $_.InterfaceMetric } | Select-Object -First 1; "
    "if ($r) { $a = Get-NetAdapter -InterfaceIndex $r.ifIndex -ErrorAction SilentlyContinue; "
    "$ip = (Get-NetIPAddress -InterfaceIndex $r.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue | Select-Object -First 1); "
    "[pscustomobject]@{ gateway = $r.NextHop; alias = $r.InterfaceAlias; medium = [int]$a.NdisPhysicalMedium; "
    "speed = [int64]$a.ReceiveLinkSpeed; desc = $a.InterfaceDescription; ip = $ip.IPAddress; prefix = [int]$ip.PrefixLength } "
    "| ConvertTo-Json -Compress }"
)


def route_info() -> dict[str, Any] | None:
    """Router-Adresse, Schnittstelle (Kabel/WLAN), Verbindungstempo und eigene IP der Standardroute."""
    if not IS_WINDOWS:
        return None
    try:
        out = _run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _ROUTE_PS], 10).strip()
        d = json.loads(out) if out else None
    except Exception:
        return None
    if not d or not d.get("gateway") or d["gateway"] == "0.0.0.0":
        return None
    # NdisPhysicalMedium 9 = WLAN (Native 802.11); 0/14 = Kabel
    return {"gateway": d["gateway"], "iface": d.get("alias"), "type": "wlan" if d.get("medium") == 9 else "lan",
            "speed_mbps": round(d["speed"] / 1e6) if d.get("speed") else None, "adapter": d.get("desc"),
            "ip": d.get("ip"), "prefix": d.get("prefix")}


# ───────── Geräte im Netz (ARP-Tabelle) ─────────

_ARP_LINE = re.compile(r"^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})\s+(\S+)", re.I)
_ARP_IFACE = re.compile(r"^\S.*?(\d+\.\d+\.\d+\.\d+)\s+---", re.M)


def parse_arp(text: str, own_ip: str | None) -> list[dict[str, str]]:
    """`arp -a` → Geräte (IP, MAC) an der Schnittstelle mit own_ip; ohne Broadcast/Multicast."""
    out: list[dict[str, str]] = []
    current: str | None = None
    for line in text.splitlines():
        m = _ARP_IFACE.match(line)
        if m:
            current = m.group(1)
            continue
        m = _ARP_LINE.match(line)
        if not m or (own_ip and current != own_ip):
            continue
        ip, mac = m.group(1), m.group(2).lower().replace("-", ":")
        first = int(ip.split(".")[0])
        if 224 <= first <= 239 or ip.endswith(".255") or mac in ("ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00"):
            continue
        out.append({"ip": ip, "mac": mac})
    return out


def neighbors(own_ip: str | None) -> list[dict[str, str]]:
    if not IS_WINDOWS:
        return []
    try:
        return parse_arp(_run(["arp", "-a"], 5), own_ip)
    except Exception:
        return []


def private_mac(mac: str) -> bool:
    """Lokal vergebene (zufällige) MAC – typisch für Handys und Tablets mit „privater WLAN-Adresse“."""
    try:
        return bool(int(mac[:2], 16) & 0x02)
    except ValueError:
        return False


# ───────── Antwortzeit des Routers ─────────

_PING_MS = re.compile(r"[=<]\s*(\d+)\s*ms", re.I)


def parse_ping(text: str) -> float | None:
    """Ausgabe von `ping -n 1` → Antwortzeit in ms; None ohne Antwort. Sprachunabhängig über „TTL=“."""
    for line in text.splitlines():
        if "TTL=" in line.upper():
            m = _PING_MS.search(line)
            return float(m.group(1)) if m else None
    return None


async def ping_rtt(host: str, timeout_ms: int = 1000) -> float | None:
    """Antwortzeit des Routers per ping.exe (ICMP braucht unter Windows keine Administratorrechte); sonst TCP."""
    if not IS_WINDOWS:
        return await tcp_rtt(host)
    try:
        out = await asyncio.to_thread(_run, ["ping", "-n", "1", "-w", str(timeout_ms), host], timeout_ms / 1000 + 3)
    except Exception:
        return None
    return parse_ping(out)


async def tcp_rtt(host: str, ports: tuple[int, ...] = (80, 443, 53), timeout: float = 1.5) -> float | None:
    """Antwortzeit in ms: Dauer des TCP-Verbindungsaufbaus. Ein abgewiesener Port ist auch eine Antwort."""
    for port in ports:
        t0 = time.perf_counter()
        try:
            _, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
            w.close()
            return (time.perf_counter() - t0) * 1000
        except ConnectionRefusedError:
            return (time.perf_counter() - t0) * 1000
        except (asyncio.TimeoutError, OSError):  # 3.10: asyncio.TimeoutError ist kein OSError
            continue
    return None


# ───────── Hinweise ─────────

def same_net(ip: str, own: str | None, prefix: int | None) -> bool:
    """Liegt ip im selben Netz wie der Laptop? Ohne bekannte Netzmaske: True (keine Falschmeldung)."""
    if not own or not prefix:
        return True
    try:
        return ipaddress.ip_address(ip) in ipaddress.ip_network(f"{own}/{prefix}", strict=False)
    except ValueError:
        return True


def net_label(ip: str | None, prefix: int | None) -> str:
    """Netz zum Vorlesen: bei /24 „192.168.0.x“, sonst „10.0.0.0/16“."""
    try:
        n = ipaddress.ip_network(f"{ip}/{prefix}", strict=False)
    except (ValueError, TypeError):
        return ip or "?"
    return ".".join(str(n.network_address).split(".")[:3]) + ".x" if n.prefixlen == 24 else str(n)


def current_label(link: dict[str, Any], wlan: dict[str, Any] | None) -> str:
    """Current network for the center (German UI text), e.g. „WLAN „RESQSIM“ (192.168.1.x)“."""
    net = net_label(link.get("ip"), link.get("prefix"))
    return f"WLAN „{wlan['ssid']}“ ({net})" if link["type"] == "wlan" and wlan and wlan.get("ssid") else f"Netz {net}"


_KIND_DE = {"camera": "Kamera", "mic": "Mikrofon"}


def foreign_hint(foreign: Sequence[dict[str, str]], now: str) -> tuple[str, str]:
    """One hint for all devices set up in another network (device_nets.py): (text, remedy)."""
    names = [f"{_KIND_DE[d['kind']]} „{d['name']}“" if d["kind"] in _KIND_DE else d["name"] for d in foreign]
    homes = list(dict.fromkeys(d["home"] or f"Adresse {d['host']}" for d in foreign))
    kinds = {d["kind"] for d in foreign}
    fix = []
    if kinds & {"mic", "speaker"}:
        fix.append("unter „Mikrofone“ auf „Im aktuellen Netz suchen“ tippen")
    if "camera" in kinds:
        fix.append("bei der Kamera „Neue Adresse suchen“ wählen")
    return (f"Anderes Netz als beim Einrichten: {', '.join(names)}",
            f"Laptop jetzt: {now}. Eingerichtet: {', '.join(homes)}. Ins alte Netz wechseln – oder die Geräte an diesen Router "
            f"anschließen und {' bzw. '.join(fix)}.")


def hints(link: dict[str, Any] | None, wlan: dict[str, Any] | None, gw: dict[str, Any] | None, has_cams: bool,
          foreign: Sequence[dict[str, str]] = ()) -> list[dict[str, str]]:
    """Konkrete Hinweise mit Abhilfe; level bad (rot), warn (gelb), info (grau).

    id: kind of the hint, independent of the values in the text (the center lets the user acknowledge yellow ones)."""
    out: list[dict[str, str]] = []

    def add(hint_id: str, level: str, text: str, fix: str = "") -> None:
        out.append({"id": hint_id, "level": level, "text": text, "fix": fix})

    if not link:
        add("no_router", "bad", "Kein Router gefunden", "WLAN verbinden oder Netzwerkkabel zum Router anstecken.")
        return out
    if gw and gw["samples"] >= 2:
        if gw["avg_ms"] is None:
            add("dead", "bad", "Router antwortet nicht", "Strom und Kabel des Routers prüfen, ggf. Router neu starten.")
        elif gw["loss_pct"] and gw["loss_pct"] >= 20:
            add("loss", "warn", f"Verbindung zum Router setzt aus ({gw['loss_pct']} % ohne Antwort)",
                "Näher an den Router oder den Laptop per Kabel anschließen.")
        elif gw["avg_ms"] > 30 or (gw["jitter_ms"] or 0) > 25:
            add("slow", "warn", f"Router antwortet langsam (Ø {gw['avg_ms']:.0f} ms)",
                "Das WLAN ist ausgelastet oder gestört – Laptop per Kabel anschließen oder näher an den Router.")
    if foreign:
        add("foreign", "bad", *foreign_hint(foreign, current_label(link, wlan)))
    if link["type"] == "wlan" and wlan:
        if wlan["band"] == "2.4":
            add("band24", "warn", "Laptop im 2,4-GHz-Band",
                "5 GHz ist deutlich schneller: im Router getrennte WLAN-Namen für 2,4 und 5 GHz vergeben und das 5-GHz-WLAN wählen – oder per Kabel.")
        if wlan["signal"] is not None and wlan["signal"] < 40:
            add("signal", "bad" if wlan["signal"] < 25 else "warn", f"Schwaches WLAN-Signal ({wlan['signal']} %)",
                "Laptop näher an den Router stellen oder per Kabel anschließen.")
        if has_cams:
            add("wlan", "info", "Laptop per WLAN verbunden", "Am stabilsten läuft die Aufnahme, wenn der Laptop per Kabel am Router hängt.")
    return out


# ───────── Laufende Messung ─────────

class NetMonitor:
    """Misst laufend im Hintergrund: Router-Antwortzeit alle 5 s, Verbindung und Geräte alle 30 s."""

    PING_EVERY = 5.0
    INFO_EVERY = 30.0

    def __init__(self) -> None:
        self.link: dict[str, Any] | None = None
        self.wlan: dict[str, Any] | None = None
        self.arp: list[dict[str, str]] = []
        self.rtts: deque[float | None] = deque(maxlen=12)
        self.updated = 0.0
        self._info_at = 0.0
        self._wake = asyncio.Event()

    def refresh(self) -> None:
        """Nächste Runde sofort (z. B. wenn die Zentrale „Neu prüfen“ wählt)."""
        self._info_at = 0.0
        self._wake.set()

    async def _info(self) -> None:
        link, wlan = await asyncio.gather(asyncio.to_thread(route_info), asyncio.to_thread(wlan_info))
        # read before anything is replaced: link and ARP table must belong to the same network (router MAC in current())
        arp = await asyncio.to_thread(neighbors, link["ip"] if link else None)
        if (link or {}).get("gateway") != (self.link or {}).get("gateway"):
            self.rtts.clear()  # anderer Router: alte Messwerte gelten nicht mehr
        self.link, self.wlan, self.arp = link, wlan if (link and link["type"] == "wlan") else None, arp

    def current(self) -> dict[str, Any] | None:
        """Network the laptop is in now: own ip and prefix, MAC of the router (None: not in the ARP table), label."""
        if not self.link:
            return None
        router = next((n["mac"] for n in self.arp if n["ip"] == self.link["gateway"]), None)
        return {"ip": self.link.get("ip"), "prefix": self.link.get("prefix"), "router": router,
                "label": current_label(self.link, self.wlan)}

    async def run(self) -> None:
        while True:
            with contextlib.suppress(Exception):
                if time.time() - self._info_at >= self.INFO_EVERY:
                    self._info_at = time.time()
                    await self._info()
                if self.link:
                    self.rtts.append(await ping_rtt(self.link["gateway"]))
                self.updated = time.time()
            self._wake.clear()
            with contextlib.suppress(asyncio.TimeoutError):
                await asyncio.wait_for(self._wake.wait(), self.PING_EVERY)

    def gateway_stats(self) -> dict[str, Any] | None:
        if not self.link:
            return None
        ok = [r for r in self.rtts if r is not None]
        n = len(self.rtts)
        avg = sum(ok) / len(ok) if ok else None
        jitter = (sum(abs(a - b) for a, b in itertools.pairwise(ok)) / (len(ok) - 1)) if len(ok) > 1 else None
        last = self.rtts[-1] if self.rtts else None
        return {"ip": self.link["gateway"], "last_ms": round(last, 1) if last is not None else None,
                "avg_ms": round(avg, 1) if avg is not None else None, "jitter_ms": round(jitter, 1) if jitter is not None else None,
                "loss_pct": round(100 * (n - len(ok)) / n) if n else None, "samples": n}

    def snapshot(self, cameras: list[Any], clients: list[dict[str, Any]],
                 foreign: Sequence[dict[str, str]] = ()) -> dict[str, Any]:
        """Zustand für die Zentrale; Geräte im Netz werden Router, Laptop, Kameras und Ansichten zugeordnet.
        foreign: devices set up in another network (device_nets.py)."""
        gw = self.gateway_stats()
        own = (self.link or {}).get("ip")
        cams = {c.ip: c for c in cameras if getattr(c, "ip", "") and c.kind in ("onvif", "rtsp")}
        views: dict[str, list[str]] = {}
        for c in clients:
            if not c.get("remote") and c.get("ip"):
                views.setdefault(c["ip"], []).append(c["device"])
        devices: list[dict[str, Any]] = []
        seen: set[str] = set()

        def dev(ip: str, mac: str | None) -> dict[str, Any]:
            if gw and ip == gw["ip"]:
                return {"ip": ip, "mac": mac, "kind": "router", "name": "Router"}
            if ip in cams:
                return {"ip": ip, "mac": mac, "kind": "camera", "name": cams[ip].name}
            if ip in views:
                return {"ip": ip, "mac": mac, "kind": "view", "name": ", ".join(sorted(set(views[ip])))}
            return {"ip": ip, "mac": mac, "kind": "other", "name": "", "private": bool(mac and private_mac(mac))}

        for n in self.arp:
            if n["ip"] != own:
                devices.append(dev(n["ip"], n["mac"]))
                seen.add(n["ip"])
        # Kameras und Ansichten, die (noch) nicht in der ARP-Tabelle stehen, trotzdem zeigen
        for ip in [*cams, *views]:
            if ip not in seen and ip != own and ip not in ("127.0.0.1", "::1"):
                devices.append({**dev(ip, None), "seen": False})
                seen.add(ip)
        order = {"router": 0, "camera": 1, "view": 2, "other": 3}
        devices.sort(key=lambda d: (order[d["kind"]], tuple(int(x) for x in d["ip"].split(".")) if d["ip"].count(".") == 3 else ()))
        return {
            "ssid": (self.wlan or {}).get("ssid"),
            "link": self.link, "wlan": self.wlan, "gateway": gw, "devices": devices,
            "hints": hints(self.link, self.wlan, gw, bool(cams), foreign),
            "foreign": list(foreign),
            "at": int(self.updated * 1000) or None,
        }
