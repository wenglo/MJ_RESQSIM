"""Kameras automatisch einrichten: Zugangsdaten finden und Kameras mit neuer IP-Adresse von selbst wiederfinden.

- Zugangsdaten: Nach „Im Netz suchen“ probiert der Hub für jede neue Kamera zuerst die Zugangsdaten, die in RESQSIM
  schon einmal funktioniert haben (eingerichtete Kameras und gemerkte in data/camera_logins.json – dort bleiben sie,
  auch wenn die Kamera gelöscht wird), dann eine kurze Liste gängiger Werkseinstellungen. Nur auf Knopfdruck, nie im
  Hintergrund: In fremden Netzen sollen keine Standardpasswörter an fremden Geräten ausprobiert werden, und manche
  Kameras sperren nach Fehlversuchen.
- Hinzugefügt wird nichts von selbst – die Zentrale zeigt „bereit – Hinzufügen“, ein Klick bestätigt.
- Ersatzsuche: Manche Kameras antworten nicht auf WS-Discovery. Dann prüft der Hub kleine lokale Netze (höchstens /24,
  z. B. eigener Router oder Laptop-Hotspot) auf ONVIF-Ports und fragt dort die Uhrzeit ab (geht ohne Passwort).
  Große Netze (Firmen-/Dienststellen-WLAN) werden bewusst nicht abgesucht.
- Wiederfinden: Antwortet eine gespeicherte IP-Kamera nicht mehr, sucht der Hub sie anhand der Seriennummer unter
  einer neuen Adresse (DHCP) – höchstens einmal pro Minute und Kamera, mit den gespeicherten Zugangsdaten; die
  Ersatzsuche dabei höchstens alle 5 Minuten (Kameras ohne WS-Discovery, z. B. nach Wechsel Hotspot → Router).
"""
from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import json
import time
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

import httpx

from .cameras import StreamDenied, rtsp_status
from .network import IS_WINDOWS, _run, neighbors
from .talkback import VOG_PATH

#: gängige Werkseinstellungen (Benutzer, Passwort) – bewusst kurz, siehe oben
DEFAULT_LOGINS: tuple[tuple[str, str], ...] = (
    ("admin", "admin"),
    ("admin", ""),
    ("admin", "123456"),
    ("admin", "12345"),
)
#: höchstens so viele Anmeldeversuche je Kamera (bekannte + Werkseinstellungen)
MAX_TRIES = 8
#: zwischengespeicherte Zugangsdaten aus der Suche gelten so lange (Sekunden)
LOGIN_TTL = 15 * 60

_AUTH_HINTS = ("notauthorized", "not authorized", "unauthorized", "401", "authentication failed")


def is_auth_error(e: BaseException) -> bool:
    """Lehnt die Kamera nur die Zugangsdaten ab (weiter probieren) – oder ist sie gar nicht erreichbar (aufhören)?"""
    text = str(e).lower()
    return any(h in text for h in _AUTH_HINTS)


def login_candidates(known: Iterable[tuple[str, str]]) -> list[tuple[str, str, str]]:
    """Reihenfolge der Versuche: bekannte Zugangsdaten zuerst, dann Werkseinstellungen; ohne Doppelte.

    Liefert (Benutzer, Passwort, Herkunft) mit Herkunft „bekannt“ oder „werk“.
    """
    out: list[tuple[str, str, str]] = []
    seen: set[tuple[str, str]] = set()
    for (user, pw), src in [*((k, "bekannt") for k in known), *((d, "werk") for d in DEFAULT_LOGINS)]:
        if not user or (user, pw) in seen:
            continue
        seen.add((user, pw))
        out.append((user, pw, src))
    return out[:MAX_TRIES]


def find_login(host: str, port: int, candidates: list[tuple[str, str, str]],
               probe: Callable[[str, int, str, str], dict[str, Any]]) -> dict[str, Any]:
    """Zugangsdaten der Reihe nach probieren.

    Ergebnis: {"status": "ok", "user", "password", "source", "res"} – oder {"status": "login"} (alle abgelehnt)
    bzw. {"status": "error", "error"} (Kamera nicht erreichbar oder kein ONVIF; dann nicht weiter probieren)
    bzw. {"status": "stream", "user", "error"} (ONVIF-Anmeldung geklappt, Videostream gesperrt: ONVIF in der
    Kamera-App einschalten und das dort vergebene Passwort eintragen – weitere Werkspasswörter helfen nicht).
    """
    for user, pw, src in candidates:
        try:
            res = probe(host, port, user, pw)
        except StreamDenied as e:
            return {"status": "stream", "user": user, "error": str(e)}
        except Exception as e:
            if is_auth_error(e):
                continue
            return {"status": "error", "error": str(e)}
        return {"status": "ok", "user": user, "password": pw, "source": src, "res": res}
    return {"status": "login"}


def summarize(res: dict[str, Any]) -> dict[str, Any]:
    """Kurzbeschreibung einer gefundenen Kamera für die Zentrale (ohne Zugangsdaten und Stream-Adressen)."""
    info = res.get("info") or {}

    def size(p: dict[str, Any] | None) -> str:
        return f"{p.get('width')}×{p.get('height')}" if p and p.get("width") else ""

    return {"manufacturer": info.get("manufacturer", ""), "model": info.get("model", ""),
            "live": size(res.get("live")), "record": size(res.get("record"))}


# ───────── Ersatzsuche: kleine lokale Netze nach ONVIF-Kameras absuchen ─────────

#: übliche ONVIF-Ports (80 Standard, 8000 viele WLAN-Kameras, 2020 Tapo, 8899 XMeye/iCSee, 8080)
SCAN_PORTS = (80, 8000, 8080, 2020, 8899)
#: nur Netze mit höchstens so vielen Adressen (/24)
SCAN_MIN_PREFIX = 24
#: nur private Heim-/Router-Netze (kein Loopback, kein APIPA, keine öffentlichen Adressen)
_RFC1918 = tuple(ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))

_IFACES_PS = ("Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | "
              "Select-Object IPAddress, PrefixLength | ConvertTo-Json -Compress")


def lan_networks() -> list[tuple[str, int]]:
    """Eigene IPv4-Adressen mit Präfixlänge (Windows); sonst leer."""
    if not IS_WINDOWS:
        return []
    try:
        d = json.loads(_run(["powershell", "-NoProfile", "-NonInteractive", "-Command", _IFACES_PS], 10).strip() or "[]")
    except Exception:
        return []
    rows = d if isinstance(d, list) else [d]
    return [(str(r["IPAddress"]), int(r["PrefixLength"])) for r in rows if r.get("IPAddress") and r.get("PrefixLength")]


def scan_hosts(nets: Iterable[tuple[str, int]]) -> list[str]:
    """Adressen, die abgesucht werden: nur private Netze (RFC 1918) bis /24, ohne eigene Adressen."""
    own = {ip for ip, _ in nets}
    hosts: list[str] = []
    for ip, prefix in nets:
        try:
            net = ipaddress.ip_network(f"{ip}/{prefix}", strict=False)
        except ValueError:
            continue
        if prefix < SCAN_MIN_PREFIX or not any(net.subnet_of(p) for p in _RFC1918):
            continue
        hosts += [str(h) for h in net.hosts() if str(h) not in own and str(h) not in hosts]
    return hosts


_TIME_REQ = ('<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">'
             '<s:Body><GetSystemDateAndTime xmlns="http://www.onvif.org/ver10/device/wsdl"/></s:Body></s:Envelope>')


async def _port_open(host: str, port: int, timeout: float) -> bool:
    try:
        _, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
    except Exception:
        return False
    w.close()
    with contextlib.suppress(Exception):
        await w.wait_closed()
    return True


async def _is_onvif(client: httpx.AsyncClient, host: str, port: int) -> bool | None:
    """Is there an ONVIF device? GetSystemDateAndTime needs no password. None = no answer at all (worth a retry)."""
    try:
        r = await client.post(f"http://{host}:{port}/onvif/device_service", content=_TIME_REQ,
                              headers={"Content-Type": "application/soap+xml; charset=utf-8"})
    except Exception:
        return None
    return "GetSystemDateAndTimeResponse" in r.text


#: Right after the port sweep (hundreds of connection attempts, unanswered ARP requests) Windows on WLAN gets no
#: connection through for ~2–3 s – measured: the Pi's RTSP port timed out right after the sweep and answered in 0.1 s
#: two seconds later. So a follow-up check without any answer is retried after a pause; a real answer is final.
SETTLE_TRIES = 3
SETTLE_PAUSE = 1.5


async def _settled(check: Callable[[], Any], tries: int | None = None, pause: float | None = None) -> Any:
    """Run an async check until it returns something other than None (= no answer), at most `tries` times.
    Defaults are read at call time (SETTLE_TRIES, SETTLE_PAUSE), so tests can patch them."""
    tries = SETTLE_TRIES if tries is None else tries
    pause = SETTLE_PAUSE if pause is None else pause
    for i in range(tries):
        if (res := await check()) is not None or i == tries - 1:
            return res
        await asyncio.sleep(pause)
    return None


#: gleichzeitige Verbindungsversuche: Windows verliert bei 256 Antworten (Kamera am Hotspot übersehen), 128 ging
#: im Test gerade noch – 96 mit Abstand (≈ 7 s je /24-Netz)
SCAN_PARALLEL = 96


async def scan_onvif(hosts: list[str], ports: Iterable[int] = SCAN_PORTS, connect_timeout: float = 0.5,
                     parallel: int = SCAN_PARALLEL) -> list[dict[str, Any]]:
    """Adressen auf offene ONVIF-Ports prüfen; je Kamera der erste passende Port. Format wie cameras.discover()."""
    sem = asyncio.Semaphore(parallel)
    ports = list(ports)

    async def check(host: str, port: int) -> tuple[str, int] | None:
        async with sem:
            return (host, port) if await _port_open(host, port, connect_timeout) else None

    open_ = [x for x in await asyncio.gather(*(check(h, p) for h in hosts for p in ports)) if x]
    found: dict[str, dict[str, Any]] = {}
    async with httpx.AsyncClient(timeout=3) as client:
        oks = await asyncio.gather(*(_settled(lambda h=h, p=p: _is_onvif(client, h, p)) for h, p in open_))
    for (h, p), ok in zip(open_, oks, strict=True):
        if ok and h not in found:
            found[h] = {"host": h, "port": p, "name": "", "hardware": "", "via": "scan"}
    return list(found.values())


# ───────── Network microphones: find audio streams (Raspberry Pi, scripts/pi/setup-audio.sh) on the local network ─────────

#: RTSP port of the Pi script (MediaMTX, --port); scans the same small private networks as for cameras (scan_hosts)
NET_MIC_PORTS = (8554,)
#: paths of the Pi script: mic1 (or left channel), mic2 (right channel, only with --split)
NET_MIC_PATHS = ("mic1", "mic2")


#: connect timeout of the calm second pass (few hosts, one at a time per host)
CALM_TIMEOUT = 2.0


def lan_neighbors() -> list[str]:
    """IPv4 addresses the laptop has resolved via ARP (all interfaces) – after the sweep these are the devices that are
    actually there, usually only a handful."""
    return [n["ip"] for n in neighbors(None)]


async def open_rtsp(hosts: list[str], ports: Iterable[int] = NET_MIC_PORTS, connect_timeout: float = 0.5,
                    parallel: int = SCAN_PARALLEL, known: Iterable[str] = ()) -> list[tuple[str, int]]:
    """Hosts with an open RTSP port (host, port). mDNS names ("….local") are deliberately not used: on a router without
    internet the laptop does not resolve them reliably (scripts/pi/README.md).

    The fast sweep (0.5 s per host, many in parallel) misses devices on a busy WLAN – measured: the live Pi was missed in
    2 of 4 searches. So a calm second pass checks again, with a longer timeout and retries, every swept host the laptop
    now knows via ARP plus `known` (hosts of mics already added)."""
    sem = asyncio.Semaphore(parallel)
    ports, known = list(ports), list(known)

    async def check(host: str, port: int) -> tuple[str, int] | None:
        async with sem:
            return (host, port) if await _port_open(host, port, connect_timeout) else None

    open_ = [x for x in await asyncio.gather(*(check(h, p) for h in hosts for p in ports)) if x]
    swept = set(hosts)
    calm = [h for h in dict.fromkeys([*known, *await asyncio.to_thread(lan_neighbors)]) if h in swept or h in known]

    async def recheck(host: str, port: int) -> tuple[str, int] | None:
        async def attempt() -> bool | None:   # None = no connection, try again after a pause
            return True if await _port_open(host, port, CALM_TIMEOUT) else None
        return (host, port) if await _settled(attempt) else None

    return open_ + [x for x in await asyncio.gather(*(recheck(h, p) for h in calm for p in ports if (h, p) not in open_)) if x]


async def _describe(servers: Iterable[tuple[str, int]], paths: Iterable[str]) -> dict[tuple[str, int, str], int | None]:
    """One unauthenticated DESCRIBE per server and path (the Pi lets anyone read) → RTSP status code."""
    keys = [(h, p, path) for h, p in servers for path in paths]
    codes = await asyncio.gather(*(_settled(lambda u=f"rtsp://{h}:{p}/{path}": asyncio.to_thread(rtsp_status, u, "", "", 3.0))
                                   for h, p, path in keys))
    return dict(zip(keys, codes, strict=True))


def _hit(host: str, port: int, path: str) -> dict[str, Any]:
    return {"url": f"rtsp://{host}:{port}/{path}", "host": host, "port": port, "path": path}


async def live_mics(servers: Iterable[tuple[str, int]], paths: Iterable[str] = NET_MIC_PATHS) -> list[dict[str, Any]]:
    """Running audio streams. A hit needs status 200 – MediaMTX answers 404 while nothing is published on the path."""
    return [_hit(*k) for k, code in (await _describe(servers, paths)).items() if code == 200]


#: path that no Pi has: tells MediaMTX (400 for an unknown path) from servers that answer 404 to everything
UNKNOWN_PATH = "resqsim-probe"


async def speakers(servers: Iterable[tuple[str, int]]) -> list[dict[str, Any]]:
    """Pis with a speaker for announcements (path "vog") – found without playing a sound. MediaMTX answers DESCRIBE with
    404 for a configured path nobody sends to (idle speaker), 200 during an announcement and 400 for a path that is not
    configured (measured with v1.22.1, the version of the Pi script)."""
    servers = list(servers)
    codes = await _describe(servers, (VOG_PATH, UNKNOWN_PATH))
    return [_hit(h, p, VOG_PATH) for h, p in servers
            if codes[h, p, VOG_PATH] in (200, 404) and codes[h, p, UNKNOWN_PATH] == 400]


async def scan_net_mics(hosts: list[str], known: Iterable[str] = ()) -> list[dict[str, Any]]:
    return await live_mics(await open_rtsp(hosts, known=known))


async def scan_speakers(hosts: list[str], known: Iterable[str] = ()) -> list[dict[str, Any]]:
    return await speakers(await open_rtsp(hosts, known=known))


async def scan_pi_audio(hosts: list[str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(mics, speakers) with a single sweep of the network."""
    servers = await open_rtsp(hosts)
    return await live_mics(servers), await speakers(servers)


def new_hosts(wanted: dict[str, set[str]], hits: Iterable[dict[str, Any]], taken: Iterable[str] = ()) -> dict[str, str]:
    """Old host → new host for devices whose address changed with the network. wanted: old host → paths used there.
    Only clear cases: exactly one found host offers all these paths, and no other old host could be the same one."""
    offers: dict[str, set[str]] = {}
    for d in hits:
        offers.setdefault(d["host"], set()).add(d["path"])
    taken = set(taken)
    fits = {old: [h for h, have in offers.items() if paths <= have and h not in taken] for old, paths in wanted.items()}
    return {old: hs[0] for old, hs in fits.items()
            if len(hs) == 1 and not any(hs[0] in other for o, other in fits.items() if o != old)}


def merge_found(discovered: list[dict[str, Any]], scanned: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Treffer der Ersatzsuche ergänzen, die WS-Discovery nicht kennt (gleiche Adresse: Discovery hat Vorrang)."""
    hosts = {d.get("host") for d in discovered}
    return [*discovered, *(s for s in scanned if s["host"] not in hosts)]


class SavedLogins:
    """Zugangsdaten, mit denen schon einmal eine Kamera eingerichtet wurde (data/camera_logins.json, nur lokal).

    Wer seinen Kameras immer dasselbe Passwort gibt, muss es so nur einmal eintragen. Neueste zuerst, höchstens MAX.
    """

    MAX = 4

    def __init__(self, path: Path) -> None:
        self.path = path

    def list(self) -> list[tuple[str, str]]:
        try:
            rows = json.loads(self.path.read_text(encoding="utf-8")).get("logins", [])
        except (OSError, ValueError, AttributeError):
            return []
        return [(str(r["user"]), str(r.get("password", ""))) for r in rows if isinstance(r, dict) and r.get("user")]

    def remember(self, user: str, password: str) -> None:
        if not user:
            return
        rows = [(user, password), *(x for x in self.list() if x != (user, password))][: self.MAX]
        self.path.write_text(json.dumps({"logins": [{"user": u, "password": p} for u, p in rows]}, indent=2),
                             encoding="utf-8")


class LoginCache:
    """Zugangsdaten, die bei der Suche funktioniert haben – damit „Hinzufügen“ sie verwenden kann, ohne dass
    Passwörter an den Browser gehen. Schlüssel „IP:Port“, gültig LOGIN_TTL Sekunden."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._items: dict[str, tuple[str, str, float]] = {}

    def put(self, host: str, port: int, user: str, password: str) -> None:
        self._items[f"{host}:{port}"] = (user, password, self.clock())

    def get(self, host: str, port: int) -> tuple[str, str] | None:
        item = self._items.get(f"{host}:{port}")
        if not item or self.clock() - item[2] > LOGIN_TTL:
            self._items.pop(f"{host}:{port}", None)
            return None
        return item[0], item[1]


class AutoRelocate:
    """Entscheidet, wann eine nicht erreichbare IP-Kamera unter neuer Adresse gesucht wird."""

    #: so lange muss die Kamera am Stück nicht antworten (Sekunden), bevor gesucht wird
    AFTER = 10
    #: frühestens so oft je Kamera (Sekunden)
    EVERY = 60
    #: Ersatzsuche (Absuchen des Netzes) seltener als WS-Discovery – Kameras ohne Discovery-Antwort, z. B. nach dem
    #: Wechsel vom Handy-Hotspot an den Router, werden trotzdem gefunden, das Netz wird aber nicht minütlich abgesucht
    SCAN_EVERY = 300

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.dead_since: dict[str, float] = {}
        self.last_try: dict[str, float] = {}
        self.last_scan: dict[str, float] = {}

    def update(self, cid: str, reachable: bool) -> bool:
        """Messergebnis eintragen; True = jetzt suchen."""
        now = self.clock()
        if reachable:
            self.dead_since.pop(cid, None)
            self.last_try.pop(cid, None)
            self.last_scan.pop(cid, None)
            return False
        since = self.dead_since.setdefault(cid, now)
        if now - since < self.AFTER or now - self.last_try.get(cid, -1e9) < self.EVERY:
            return False
        self.last_try[cid] = now
        return True

    def want_scan(self, cid: str) -> bool:
        """Bei dieser Suche auch das Netz absuchen? Beim ersten Mal ja, dann höchstens alle SCAN_EVERY Sekunden."""
        now = self.clock()
        if now - self.last_scan.get(cid, -1e9) < self.SCAN_EVERY:
            return False
        self.last_scan[cid] = now
        return True

    def forget(self, keep: Iterable[str]) -> None:
        keep = set(keep)
        for d in (self.dead_since, self.last_try, self.last_scan):
            for cid in set(d) - keep:
                d.pop(cid, None)
