"""State of the Raspberry Pi in the simulation room (network mic, speaker) for the center.

From outside: does it answer to ping, is the audio port open. With the status service of scripts/pi/pi_status.py on the
Pi also: devices plugged in, state of the audio service, uptime, temperature, undervoltage. A Pi without that service
gets the coarse states only.

States: off (no answer – switched off, or too early while booting) · starting · stuck (audio service does not come up) ·
no_mic (configured receiver not plugged in) · no_sound (service runs, but an expected mic stream is missing) · ready.
"""
from __future__ import annotations

import asyncio
import time
from collections.abc import Callable, Iterable
from typing import Any

import httpx

from .autosetup import NET_MIC_PORTS, _port_open
from .network import ping_rtt

STATUS_PORT = 8555
#: a Pi that answers but has no audio after this long is not booting any more (ANNAHME: Pi 4 needs well under a minute)
START_S = 120
MAX_BYTES = 20_000


def clean(raw: Any) -> dict[str, Any] | None:
    """Keep only known fields of the expected type – the answer comes from a device in the network."""
    if not isinstance(raw, dict) or raw.get("version") != 1:
        return None

    def num(k: str) -> float | None:
        v = raw.get(k)
        return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None

    def flag(k: str) -> bool | None:
        v = raw.get(k)
        return v if isinstance(v, bool) else None

    devs, wired = raw.get("devices"), raw.get("wired")
    return {
        "id": str(raw.get("id") or "")[:32],
        "wired": [str(a)[:45] for a in wired[:8]] if isinstance(wired, list) else None,   # None: older status service
        "uptime_s": num("uptime_s"), "temp_c": num("temp_c"), "booting": flag("booting"), "undervoltage": flag("undervoltage"),
        "service": str(raw.get("service") or "")[:20], "message": str(raw.get("message") or "")[:300],
        "mic_connected": flag("mic_connected"), "speaker_connected": flag("speaker_connected"),
        "devices": [{"name": str(d.get("name") or "")[:80], "kind": d["kind"], "active": d.get("active") is True}
                    for d in (devs if isinstance(devs, list) else [])[:16]
                    if isinstance(d, dict) and d.get("kind") in ("capture", "playback")],
    }


def classify(status: dict[str, Any] | None, port_open: bool, ping: bool, missing_mic: bool, waiting_s: float) -> str:
    """missing_mic: a mic of this Pi is set up in the center but sends nothing; waiting_s: how long the Pi has been
    answering without being ready."""
    if not status:
        if port_open:
            return "no_sound" if missing_mic else "ready"
        return "off" if not ping else "starting" if waiting_s < START_S else "stuck"
    up = status["uptime_s"]
    starting = bool(status["booting"]) or (up if up is not None else waiting_s) < START_S
    if status["service"] != "active" or not port_open:
        return "starting" if starting or (status["service"] == "activating" and waiting_s < START_S) else "stuck"
    if missing_mic:
        return "no_mic" if status["mic_connected"] is False else "starting" if starting else "no_sound"
    return "ready"


async def fetch_status(host: str) -> dict[str, Any] | None:
    try:
        async with httpx.AsyncClient(timeout=4, trust_env=False) as c, \
                c.stream("GET", f"http://{host}:{STATUS_PORT}/status") as r:
            if r.status_code != 200:
                return None
            body = b""
            async for chunk in r.aiter_bytes():
                body += chunk
                if len(body) > MAX_BYTES:
                    return None
        return clean(httpx.Response(200, content=body).json())
    except (httpx.HTTPError, httpx.InvalidURL, ValueError):
        return None


async def one_per_pi(hits: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Search hits with every Pi only once: on cable and WLAN at the same time it answers at two addresses, which looked
    like two devices. Keeps the cable address. Adds link ("cable", "wlan", "" unknown) and same (its other addresses)."""
    hosts = list(dict.fromkeys(d["host"] for d in hits))
    status = dict(zip(hosts, await asyncio.gather(*(fetch_status(h) for h in hosts)), strict=True))

    def link(host: str) -> str:
        wired = (status[host] or {}).get("wired")
        return "" if wired is None else "cable" if host in wired else "wlan"

    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for d in hits:
        groups.setdefault(((status[d["host"]] or {}).get("id") or d["host"], d["path"]), []).append(d)
    out = []
    for group in groups.values():
        best = min(group, key=lambda d: link(d["host"]) != "cable")
        out.append({**best, "link": link(best["host"]), "same": [d["host"] for d in group if d is not best]})
    return out


#: several addresses of one Pi: the worst state counts, "off" only when no address answers
_ORDER = ("stuck", "no_mic", "no_sound", "starting", "ready", "off")


class PiMonitor:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.pis: dict[str, dict[str, Any]] = {}
        self._since: dict[str, float] = {}    # answering without being ready since
        self._missed: dict[str, int] = {}
        self._ids: dict[str, str] = {}        # address → id of the Pi, kept while it does not answer

    async def fetch(self, host: str) -> dict[str, Any] | None:
        return await fetch_status(host)

    async def check(self, host: str, missing_mic: bool) -> None:
        status, port_open = await asyncio.gather(self.fetch(host), _port_open(host, NET_MIC_PORTS[0], 2.0))
        answers = bool(status or port_open)
        ping = answers or await ping_rtt(host) is not None
        old = self.pis.get(host)
        self._missed[host] = 0 if port_open else self._missed.get(host, 0) + 1
        if old and old["state"] in ("ready", "no_sound", "no_mic") and self._missed[host] == 1:
            return   # a single lost answer on a busy WLAN is not a restart
        now = self.clock()
        since = self._since.setdefault(host, now) if ping else now
        state = classify(status, port_open, ping, missing_mic, now - since)
        if state in ("off", "ready"):
            self._since.pop(host, None)
        if status and status["id"]:
            self._ids[host] = status["id"]
        self.pis[host] = {"host": host, "state": state, "status": status}

    async def run_once(self, hosts: dict[str, bool]) -> list[tuple[str, str]]:
        """hosts: address → is one of its mics missing? Returns the Pis whose state changed: (host, state)."""
        self.forget(hosts)
        before = {p["host"]: p["state"] for p in self.list()}
        await asyncio.gather(*(self.check(h, m) for h, m in hosts.items()))
        return [(p["host"], p["state"]) for p in self.list() if before.get(p["host"]) != p["state"]]

    def forget(self, keep: Iterable[str]) -> None:
        keep = set(keep)
        for d in (self.pis, self._since, self._missed, self._ids):
            for h in set(d) - keep:
                d.pop(h, None)

    def list(self) -> list[dict[str, Any]]:
        """One entry per Pi: mic and speaker may be set up with different addresses of the same Pi (cable, WLAN)."""
        groups: dict[str, list[str]] = {}
        for h in sorted(self.pis):
            groups.setdefault(self._ids.get(h) or h, []).append(h)
        out = []
        for hosts in groups.values():
            worst = min((self.pis[h] for h in hosts), key=lambda p: _ORDER.index(p["state"]))
            out.append({**worst, "host": hosts[0], "hosts": hosts})
        return out
