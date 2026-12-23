"""Which network was a device set up in? Tells the center when the laptop is now in a different one.

Cause: RESQSIM was connected to another router, but the network mic and the speaker still had addresses of the old
network. Nothing said so – the mic was just silent and the addresses had to be found by trial and error.

A device counts as "in another network" only while it does not answer, and if
  - its IP address is outside the laptop's network, or
  - it last answered behind another router. The router is recognised by its MAC address, because many routers use the
    same addresses (192.168.0.x, 192.168.1.x). The hub remembers it per device address (data/device_nets.json).
"""
from __future__ import annotations

import contextlib
import json
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .network import same_net


@dataclass(frozen=True)
class NetDevice:
    """Configured device with an address in the network. alive: True = answers, False = does not, None = not measured yet."""
    id: str
    kind: str    # camera | mic | speaker
    name: str
    host: str
    alive: bool | None


class DeviceNets:
    """Device address → network it last answered in: {"router": MAC, "label": text for the center}."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.home: dict[str, dict[str, str]] = {}
        with contextlib.suppress(OSError, ValueError, AttributeError, TypeError):
            raw = json.loads(path.read_text(encoding="utf-8"))["home"]
            self.home = {str(h): {"router": str(n["router"]), "label": str(n["label"])} for h, n in raw.items()}

    def learn(self, devices: Iterable[NetDevice], now: dict[str, Any] | None) -> None:
        """Remember the current network for every device that answers; forget addresses that are no longer configured."""
        devices = list(devices)
        home = {d.host: self.home[d.host] for d in devices if d.host in self.home}
        if now and now.get("router"):
            home.update({d.host: {"router": now["router"], "label": now["label"]} for d in devices if d.alive})
        if home != self.home:
            self.home = home
            with contextlib.suppress(OSError):
                self.path.write_text(json.dumps({"home": home}, indent=2, ensure_ascii=False), encoding="utf-8")

    def foreign(self, devices: Iterable[NetDevice], now: dict[str, Any] | None) -> list[dict[str, str]]:
        """Devices set up in another network than the laptop's current one; home: label of that network ("" = unknown)."""
        if not now:
            return []
        out = []
        for d in devices:
            home = self.home.get(d.host)
            other_router = bool(home and now.get("router") and home["router"] != now["router"])
            if d.alive is False and (other_router or not same_net(d.host, now.get("ip"), now.get("prefix"))):
                out.append({"id": d.id, "kind": d.kind, "name": d.name, "host": d.host,
                            "home": home["label"] if home else ""})
        return out
