"""Öffentliche Adresse aufs Handy schicken – kostenlos, ohne Konto und ohne Telefonnummer.

ntfy: Push-Nachricht an ein zufälliges, geheimes Thema; in der ntfy-App (Android/iOS) abonnieren.

Achtung: Die Nachricht enthält den Link samt Zugangsschlüssel und läuft über den jeweiligen Dienst.
Empfänger mit Rolle „publikum“ bekommen nur den Publikums-Link, „team“ alle Links.
"""
from __future__ import annotations

import json
import re
import secrets
import threading
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import httpx

NTFY_SERVER = "https://ntfy.sh"


@dataclass
class Recipient:
    id: str
    kind: str = "ntfy"
    label: str = ""
    topic: str = ""      # ntfy: geheimes Thema
    role: str = "team"   # team | publikum
    auto: bool = True    # bei jedem Start automatisch senden

    def public(self) -> dict[str, Any]:
        return {**asdict(self), "subscribe": f"{NTFY_SERVER}/{self.topic}"}


def build_message(links: dict[str, str], role: str) -> str:
    if role == "publikum":
        return f"MJ_RESQSIM – Live zuschauen:\n{links['audience']}"
    return (f"MJ_RESQSIM ist online.\nZentrale: {links['center']}\nPublikum: {links['audience']}\n"
            f"Debriefer: {links['debrief']}\nInstruktor: {links['instructor']}")


class Notifier:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self.recipients: list[Recipient] = []
        if path.exists():
            keys = set(Recipient.__dataclass_fields__)
            self.recipients = [Recipient(**{k: v for k, v in r.items() if k in keys})
                               for r in json.loads(path.read_text(encoding="utf-8")).get("recipients", [])
                               if r.get("kind", "ntfy") == "ntfy"]  # frühere WhatsApp-Empfänger fallen weg

    def save(self) -> None:
        with self._lock:
            self.path.write_text(json.dumps({"recipients": [asdict(r) for r in self.recipients]}, indent=2), encoding="utf-8")

    def get(self, rid: str) -> Recipient | None:
        return next((r for r in self.recipients if r.id == rid), None)

    def add(self, body: dict[str, Any]) -> Recipient:
        r = Recipient(id=secrets.token_hex(4), label=str(body.get("label") or "")[:40],
                      role="publikum" if body.get("role") == "publikum" else "team", auto=bool(body.get("auto", True)))
        topic = str(body.get("topic") or "").strip()
        r.topic = topic if re.fullmatch(r"[A-Za-z0-9_-]{12,64}", topic) else f"resqsim-{secrets.token_urlsafe(12)}"
        self.recipients.append(r)
        self.save()
        return r

    def remove(self, rid: str) -> None:
        self.recipients = [r for r in self.recipients if r.id != rid]
        self.save()

    async def send(self, r: Recipient, links: dict[str, str]) -> None:
        text = build_message(links, r.role)
        async with httpx.AsyncClient(timeout=20) as cl:
            res = await cl.post(f"{NTFY_SERVER}/{r.topic}", content=text.encode("utf-8"),
                                headers={"Title": "MJ_RESQSIM online", "Tags": "ambulance",
                                         "Click": links["audience"] if r.role == "publikum" else links["debrief"]})
            res.raise_for_status()

    async def send_auto(self, links: dict[str, str]) -> list[str]:
        errors = []
        for r in self.recipients:
            if r.auto:
                try:
                    await self.send(r, links)
                except Exception as e:
                    errors.append(f"{r.label or r.topic}: {e}")
        return errors
