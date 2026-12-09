"""Öffentliche Adresse aufs Handy schicken – kostenlos, ohne eigenes Konto beim Anbieter.

- WhatsApp über CallMeBot: Telefonnummer + persönlicher API-Key. Den Key bekommt jede Empfängerin/jeder Empfänger
  einmalig, indem sie/er dem CallMeBot-Kontakt eine Freigabe-Nachricht schickt
  (aktuelle Nummer und Text: https://www.callmebot.com/blog/free-api-whatsapp-messages/).
- ntfy: Push-Nachricht an ein zufälliges, geheimes Thema; in der ntfy-App (Android/iOS) abonnieren, keine Nummer nötig.
SMS geht nur über kostenpflichtige Anbieter (z. B. Twilio) und ist hier nicht eingebaut.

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
    kind: str            # whatsapp | ntfy
    label: str = ""
    phone: str = ""      # WhatsApp: internationale Nummer, z. B. +4366412345678
    apikey: str = ""     # WhatsApp: CallMeBot-Key
    topic: str = ""      # ntfy: geheimes Thema
    role: str = "team"   # team | publikum
    auto: bool = True    # bei jedem Start automatisch senden

    def public(self) -> dict[str, Any]:
        d = asdict(self)
        d["apikey"] = "••••" if self.apikey else ""
        if self.kind == "ntfy":
            d["subscribe"] = f"{NTFY_SERVER}/{self.topic}"
        return d


def normalize_phone(raw: str) -> str:
    """'0664 123 45 67' → '+436641234567' (ohne Vorwahl: Österreich), '0049…' → '+49…'."""
    p = re.sub(r"[\s/()\-.]", "", raw or "")
    if p.startswith("00"):
        p = "+" + p[2:]
    elif p.startswith("0"):
        p = "+43" + p[1:]
    if not re.fullmatch(r"\+\d{8,15}", p):
        raise ValueError("Telefonnummer bitte international angeben, z. B. +43 664 1234567")
    return p


def build_message(links: dict[str, str], role: str) -> str:
    if role == "publikum":
        return f"MJ_RESQSIM – Live zuschauen:\n{links['audience']}"
    return (f"MJ_RESQSIM ist online.\nPublikum: {links['audience']}\nDebriefer: {links['debrief']}\n"
            f"Instruktor: {links['instructor']}")


class Notifier:
    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self.recipients: list[Recipient] = []
        if path.exists():
            self.recipients = [Recipient(**r) for r in json.loads(path.read_text(encoding="utf-8")).get("recipients", [])]

    def save(self) -> None:
        with self._lock:
            self.path.write_text(json.dumps({"recipients": [asdict(r) for r in self.recipients]}, indent=2), encoding="utf-8")

    def get(self, rid: str) -> Recipient | None:
        return next((r for r in self.recipients if r.id == rid), None)

    def add(self, body: dict[str, Any]) -> Recipient:
        kind = str(body.get("kind") or "")
        r = Recipient(id=secrets.token_hex(4), kind=kind, label=str(body.get("label") or "")[:40],
                      role="publikum" if body.get("role") == "publikum" else "team", auto=bool(body.get("auto", True)))
        if kind == "whatsapp":
            r.phone = normalize_phone(str(body.get("phone") or ""))
            r.apikey = str(body.get("apikey") or "").strip()
            if not r.apikey:
                raise ValueError("API-Key von CallMeBot fehlt (siehe Anleitung).")
        elif kind == "ntfy":
            topic = str(body.get("topic") or "").strip()
            r.topic = topic if re.fullmatch(r"[A-Za-z0-9_-]{12,64}", topic) else f"resqsim-{secrets.token_urlsafe(12)}"
        else:
            raise ValueError("Unbekannte Art (whatsapp oder ntfy).")
        self.recipients.append(r)
        self.save()
        return r

    def remove(self, rid: str) -> None:
        self.recipients = [r for r in self.recipients if r.id != rid]
        self.save()

    async def send(self, r: Recipient, links: dict[str, str]) -> None:
        text = build_message(links, r.role)
        async with httpx.AsyncClient(timeout=20) as cl:
            if r.kind == "whatsapp":
                res = await cl.get("https://api.callmebot.com/whatsapp.php",
                                   params={"phone": r.phone, "text": text, "apikey": r.apikey})
                body = res.text.lower()
                if res.status_code >= 400 or "error" in body or "invalid" in body:
                    raise RuntimeError(f"CallMeBot: {re.sub('<[^>]+>', ' ', res.text).strip()[:200]}")
            elif r.kind == "ntfy":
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
                    errors.append(f"{r.label or r.phone or r.kind}: {e}")
        return errors
