"""Zugang: wer darf was – Zuschauer sollen nicht in Instruktor oder Zentrale gelangen.

Stufen (jede schließt die niedrigeren ein):
  VIEWER      Publikum: zuschauen (Seiten, Bühne, Medien lesen, Wiedergabe von Aufnahmen)
  MONITOR     das iPad am Übungsplatz: als Gerät am Relay anmelden, Bild spiegeln
  INSTRUCTOR  steuern: Befehle ans Gerät, Bühne, Aufnahmen
  ADMIN       Zentrale: Kameras, Profile, Tunnel, System

Woher die Stufe kommt:
  - Laptop selbst (Anfrage von 127.0.0.1 bzw. einer eigenen Adresse, nicht über den Tunnel): immer ADMIN.
    Der Laptop ist der Vertrauensanker – die Zentrale kann sich nicht selbst aussperren.
  - Sitzungs-Schlüssel je Stufe (Monitor, Instruktor, Admin): stecken in den QR-Codes/Links der Zentrale (?t=…);
    einmal geöffnet, merkt sich das Gerät ihn als Cookie. „Neue Sitzung“ in der Zentrale macht alle ungültig.
  - PIN (6 Ziffern, in der Zentrale angezeigt): zum Eintippen, gibt die Stufe INSTRUCTOR. Höchstens 5 Fehlversuche
    je Minute und Gerät.
  - Lokales Netz ohne alles: VIEWER. Über den Tunnel ohne Zugangsschlüssel: nichts (bisheriges Verhalten).
Eine Sitzung gilt, bis sie in der Zentrale erneuert wird – oder nach 24 h ohne jede Nutzung (nie mitten im Training:
solange Monitor oder Instruktor verbunden sind, gilt sie als genutzt).
"""
from __future__ import annotations

import json
import re
import secrets
import time
from collections import deque
from collections.abc import Callable
from pathlib import Path
from typing import Any

NONE, VIEWER, MONITOR, INSTRUCTOR, ADMIN = 0, 1, 2, 3, 4
LEVEL_NAME = {NONE: "keiner", VIEWER: "Publikum", MONITOR: "Monitor", INSTRUCTOR: "Instruktor", ADMIN: "Zentrale"}
#: Rolle in Links/QR-Codes → Stufe des Schlüssels
ROLE_LEVEL = {"monitor": MONITOR, "instructor": INSTRUCTOR, "admin": ADMIN}

AUTH_COOKIE = "resqsim_auth"
IDLE_S = 24 * 3600
PIN_TRIES = 5          # Fehlversuche …
PIN_WINDOW_S = 60      # … je Minute und Gerät


class RateLimited(Exception):
    def __init__(self, wait_s: int) -> None:
        super().__init__(f"Zu viele Versuche – bitte {wait_s} s warten.")
        self.wait_s = wait_s


class Sessions:
    """Die aktuelle Sitzung (data/session.json): PIN und ein Schlüssel je Stufe."""

    def __init__(self, path: Path, busy: Callable[[], bool] = lambda: False) -> None:
        self.path = path
        #: True, solange Monitor oder Instruktor verbunden sind – dann läuft die Sitzung nie ab
        self.busy = busy
        self.fails: dict[str, deque[float]] = {}
        self._saved_used = 0.0
        self.data: dict[str, Any] = {}
        try:
            d = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(d.get("tokens"), dict) and re.fullmatch(r"\d{6}", str(d.get("pin", ""))):
                self.data = d
        except Exception:
            pass
        if not self.data:
            self.renew()

    # ── Sitzung ──
    def renew(self) -> None:
        now = int(time.time() * 1000)
        self.data = {"pin": f"{secrets.randbelow(10**6):06d}",
                     "tokens": {r: secrets.token_urlsafe(18) for r in ROLE_LEVEL},
                     "created_ms": now, "used_ms": now}
        self.fails.clear()
        self._save()

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self.data, indent=2), encoding="utf-8")
        self._saved_used = time.time()

    def _touch(self) -> None:
        self.data["used_ms"] = int(time.time() * 1000)
        if time.time() - self._saved_used > 60:  # nicht bei jeder Anfrage auf die Platte
            self._save()

    def _expire(self) -> None:
        if time.time() * 1000 - self.data.get("used_ms", 0) > IDLE_S * 1000 and not self.busy():
            self.renew()

    def token(self, role: str) -> str:
        self._expire()
        return self.data["tokens"][role]

    @property
    def pin(self) -> str:
        self._expire()
        return self.data["pin"]

    def public(self) -> dict[str, Any]:
        """Für die Zentrale (nur ADMIN): PIN, Schlüssel, seit wann."""
        self._expire()
        return {"pin": self.data["pin"], "tokens": dict(self.data["tokens"]), "created_ms": self.data["created_ms"]}

    # ── Prüfen ──
    def level_of(self, token: str | None) -> int:
        """Stufe eines Schlüssels; NONE, wenn unbekannt oder abgelaufen. Vergleich in konstanter Zeit."""
        if not token:
            return NONE
        self._expire()
        best = NONE
        for role, t in self.data["tokens"].items():
            if secrets.compare_digest(token.encode(), t.encode()):
                best = max(best, ROLE_LEVEL[role])
        if best:
            self._touch()
        return best

    def check_pin(self, who: str, pin: str) -> str | None:
        """PIN prüfen → Instruktor-Schlüssel, sonst None. RateLimited nach zu vielen Fehlversuchen."""
        now = time.time()
        q = self.fails.setdefault(who, deque())
        while q and now - q[0] > PIN_WINDOW_S:
            q.popleft()
        if len(q) >= PIN_TRIES:
            raise RateLimited(int(PIN_WINDOW_S - (now - q[0])) + 1)
        if secrets.compare_digest(re.sub(r"\D", "", pin or "").encode(), self.pin.encode()):
            q.clear()
            self._touch()
            return self.data["tokens"]["instructor"]
        q.append(now)
        return None


# ───────── Wer braucht welche Stufe? (eine Tabelle für alle Seiten, Schnittstellen und Verbindungen) ─────────

_REC_READ = re.compile(r"/api/recordings/[^/]+(/files/[^/]+)?")


def required_level(method: str, path: str) -> int:
    """Mindeststufe für eine Anfrage. Unbekannte Schnittstellen brauchen ADMIN (lieber zu streng als zu offen)."""
    if path == "/center.html":
        return ADMIN
    if path == "/instructor.html":
        return INSTRUCTOR
    if path in ("/", "/index.html"):
        return MONITOR
    if path.startswith("/api/"):
        p = path[5:]
        if p in ("info", "login", "logout", "sender"):  # sender: Sendeseite einer Kamera fragt, wofür ihr Link gilt
            return VIEWER
        if method == "GET" and _REC_READ.fullmatch(path):  # Wiedergabe beim Publikum
            return VIEWER
        if p in ("stage", "talkback/live") or p.startswith(("recording", "exports/", "settings", "observers/")):
            return INSTRUCTOR
        return ADMIN  # system, identify, qr, cameras, audio-devices, profiles, access … und alles Neue
    if path.startswith("/media/ingest/") or re.search(r"/whip(/|$)", path):  # Monitorbild senden (Kameras: publish_target)
        return MONITOR
    return VIEWER  # Publikumsseite, Programmdateien, /sim, /hub, Medien lesen, Anmeldeseite


_PUBLISH = re.compile(r"^/media/(?:webrtc/([^/]+)/whip(?:/.*)?|ingest/([^/]+))$")


def publish_target(path: str) -> str | None:
    """Auf welchen Medienpfad wird gesendet? (WHIP bzw. WebSocket-Ingest), sonst None."""
    m = _PUBLISH.match(path)
    return (m.group(1) or m.group(2)) if m else None


def page_request(scope: dict[str, Any]) -> bool:
    """Seitenaufruf im Browser (dann Anmeldeseite statt Fehlermeldung)?"""
    path = scope.get("path", "")
    return scope.get("type") == "http" and scope.get("method") == "GET" and (path.endswith(".html") or path.endswith("/"))


LOGIN_PAGE = """<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#0f1c2b">
<title>MJ_RESQSIM – Anmelden</title>
<style>
*{box-sizing:border-box}html,body{margin:0;min-height:100dvh;background:#e4e6e9;color:#23272b;font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{background:#0f1c2b;color:#fff;padding:16px 20px;font-weight:700;letter-spacing:.3px}header span{font-weight:400;color:#c9ced4;margin-left:10px}
main{display:grid;place-items:center;padding:32px 16px}
form{width:min(380px,100%);background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{margin:0;background:#1d2b3b;color:#fff;font-size:17px;font-weight:600;padding:13px 18px}
.b{padding:18px;display:flex;flex-direction:column;gap:12px}p{margin:0;color:#5a6168;font-size:14.5px}
input{font:600 28px/1 ui-monospace,Consolas,monospace;letter-spacing:10px;text-align:center;padding:12px;border:1px solid #d5d8dc;border-radius:8px;width:100%}
input:focus{outline:3px solid #1f6feb;outline-offset:1px}
button{font:inherit;font-weight:600;border:0;border-radius:8px;padding:12px;background:#d6283a;color:#fff;cursor:pointer;min-height:46px}
button:disabled{opacity:.5}.err{color:#a3121f;font-size:14px;min-height:1.2em}
</style></head><body>
<header>MJ_RESQSIM<span>__WHAT__</span></header>
<main><form id="f"><h1>Anmelden</h1><div class="b">
<p>Diese Ansicht ist geschützt. Den QR-Code in der Zentrale scannen – oder die PIN eingeben, die in der Zentrale unter
„Geräte verbinden“ steht.</p>
<input id="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="······" aria-label="PIN" autofocus>
<div class="err" id="e" role="alert"></div><button id="go">Anmelden</button></div></form></main>
<script>
const f=document.getElementById('f'),pin=document.getElementById('pin'),e=document.getElementById('e'),go=document.getElementById('go');
f.addEventListener('submit',async(ev)=>{ev.preventDefault();go.disabled=true;e.textContent='';
try{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:pin.value})});
const d=await r.json().catch(()=>({}));if(r.ok){location.reload();return}
e.textContent=d.detail||'PIN falsch.';pin.select()}catch{e.textContent='Keine Verbindung zum Laptop.'}finally{go.disabled=false}});
</script></body></html>"""

ADMIN_PAGE = """<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>MJ_RESQSIM – Zentrale</title></head>
<body style="margin:0;font:16px/1.45 system-ui,sans-serif;background:#e4e6e9;color:#23272b">
<header style="background:#0f1c2b;color:#fff;padding:16px 20px;font-weight:700">MJ_RESQSIM
<span style="font-weight:400;color:#c9ced4;margin-left:10px">Zentrale</span></header>
<main style="max-width:460px;margin:32px auto;background:#fff;border-radius:12px;padding:20px 22px">
<h2 style="margin-top:0;font-size:18px">Für die Zentrale braucht es einen eigenen Link</h2>
<p style="color:#5a6168">PIN und Zugangsschlüssel öffnen nur Monitor, Instruktor und Publikum. Die Zentrale erlaubt alles
(Kameras, Zugang, alle abmelden) und hat deshalb einen eigenen Link.</p>
<p style="color:#5a6168">Am Laptop, auf dem MJ_RESQSIM läuft: in der Zentrale bei <b>„Geräte verbinden“</b> auf
<b>Zentrale</b> tippen (für ein Gerät außerhalb des WLANs oben „Öffentlich“) – QR-Code scannen oder den Link hier öffnen.</p>
</main></body></html>"""


def login_page(path: str) -> str:
    what = {"/instructor.html": "Instruktor", "/": "Monitor", "/index.html": "Monitor"}.get(path, "")
    return LOGIN_PAGE.replace("__WHAT__", what)
