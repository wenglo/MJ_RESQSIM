"""Namen der Netz-Quellen (z. B. rtsp://resqsim-av-pi.local:8554/mic1) im Hub auflösen – mit letzter bekannter Adresse.

Anlass: Am Trainings-Router ohne Internet fand MediaMTX den Raspberry Pi unter „resqsim-av-pi.local“ nicht mehr
(„lookup …: no such host“), mit Internet am selben Router schon – das Mikrofon blieb stumm, obwohl der Pi lief.
Deshalb löst der Hub die Namen selbst auf (Windows: auch mDNS/„.local“) und gibt MediaMTX immer die IP-Adresse.
Findet er einen Namen nicht, nimmt er die zuletzt gefundene Adresse (data/names.json, übersteht einen Neustart).
Mit fester Adresse (DHCP-Reservierung) ist die IP direkt in der Stream-Adresse aber das Verlässlichste.
"""
from __future__ import annotations

import contextlib
import ipaddress
import json
import socket
import threading
import time
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from .setup_tools import with_host

#: alle so viele Sekunden neu nachschlagen (neue DHCP-Adresse wird so von selbst übernommen)
REFRESH_S = 15


def name_of(url: str) -> str | None:
    """Rechnername einer Stream-Adresse, None bei einer IP-Adresse (oder ohne Host)."""
    try:
        host = urlsplit(url.strip()).hostname
    except ValueError:
        return None
    if not host:
        return None
    try:
        ipaddress.ip_address(host)
        return None
    except ValueError:
        return host.lower()


def _lookup(host: str) -> str | None:
    """IPv4-Adresse über das Betriebssystem (Windows: DNS, mDNS für .local, LLMNR) – None, wenn nicht auffindbar."""
    try:
        infos = socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        return None
    return next((str(i[4][0]) for i in infos), None)


class NameCache:
    """Rechnername → IP-Adresse. Zustand je Name: „ok“ (gerade gefunden), „cached“ (nicht gefunden, zuletzt bekannte
    Adresse) oder „unknown“ (nicht gefunden, keine Adresse bekannt)."""

    def __init__(self, path: Path, lookup: Callable[[str], str | None] | None = None) -> None:
        self.path = path
        #: None: _lookup dieses Moduls (erst beim Aufruf gesucht – Tests ersetzen es)
        self.lookup = lookup
        self._lock = threading.Lock()
        #: zuletzt gefundene Adresse je Name (gespeichert)
        self.known: dict[str, str] = {}
        #: Zustand der letzten Suche je Name
        self.state: dict[str, str] = {}
        self.checked_ms: dict[str, int] = {}
        with contextlib.suppress(Exception):
            raw = json.loads(path.read_text(encoding="utf-8"))
            self.known = {str(k): str(v) for k, v in (raw.get("known") or {}).items()}

    def _save(self) -> None:
        with contextlib.suppress(OSError):
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"known": self.known}, indent=2), encoding="utf-8")
            tmp.replace(self.path)

    def refresh(self, hosts: Iterable[str]) -> bool:
        """Namen nachschlagen (blockiert bis zu einige Sekunden je Name – im Thread aufrufen).
        True, wenn sich eine Adresse oder ein Zustand geändert hat."""
        changed = False
        for host in dict.fromkeys(h.lower() for h in hosts):
            ip = (self.lookup or _lookup)(host)
            with self._lock:
                before = (self.known.get(host), self.state.get(host))
                if ip:
                    self.known[host] = ip
                    self.state[host] = "ok"
                else:
                    self.state[host] = "cached" if host in self.known else "unknown"
                self.checked_ms[host] = int(time.time() * 1000)
                if (self.known.get(host), self.state[host]) != before:
                    changed = True
                    if self.known.get(host) != before[0]:
                        self._save()
        return changed

    def url_for(self, url: str) -> str:
        """Adresse für MediaMTX: der Name durch die (zuletzt) gefundene IP ersetzt; unbekannt → unverändert."""
        host = name_of(url)
        ip = self.known.get(host) if host else None
        return with_host(url, ip) if ip else url

    def info(self, url: str) -> dict[str, Any] | None:
        """Für die Zentrale: {name, ip, state} – None bei einer IP-Adresse in der Stream-Adresse."""
        host = name_of(url)
        if not host:
            return None
        return {"name": host, "ip": self.known.get(host), "state": self.state.get(host, "pending")}
