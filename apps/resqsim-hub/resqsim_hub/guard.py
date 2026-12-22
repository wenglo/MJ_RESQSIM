"""Zugangs-Wächter (ASGI-Middleware): prüft jede Anfrage gegen die Zugangsstufen aus access.py."""
from __future__ import annotations

import json
import time
from collections.abc import Callable
from http.cookies import SimpleCookie
from urllib.parse import parse_qs, urlencode

from starlette.types import ASGIApp, Receive, Scope, Send

from . import cameras as camlib
from .access import (
    ADMIN,
    ADMIN_PAGE,
    AUTH_COOKIE,
    INSTRUCTOR,
    LEVEL_NAME,
    MONITOR,
    NONE,
    VIEWER,
    Sessions,
    login_page,
    page_request,
    publish_target,
    required_level,
)
from .media import MONITOR_PATH
from .settings import Settings
from .talkback import VOG_PATH

KEY_COOKIE = "resqsim_key"
#: Geräte-Kennung der Instruktor-Seite (control.ts clientId) – nur das steuernde Gerät darf ändern
CLIENT_HEADER = "x-resqsim-client"
#: Sende-Link einer Kamera eines anderen Geräts (?s=<kamera>.<schlüssel>): erlaubt nur das Senden auf diese Kamera
SEND_COOKIE = "resqsim_send"


class AccessGuard:
    """Prüft jede Anfrage (Seiten, API, Medien, WebSockets) gegen die Zugangsstufen aus access.py.

    - Über den Tunnel (Cloudflare setzt cf-connecting-ip) braucht es mindestens den Zugangsschlüssel (?key=…) oder
      einen Sitzungs-Schlüssel (?t=…); im lokalen Netz ist Zuschauen offen.
    - ?key=… bzw. ?t=… setzen ein Cookie; Seitenaufrufe werden danach ohne Schlüssel in der Adresse neu geladen.
    - Die erreichte Stufe steht in scope["resqsim_level"] (Relay und Hub prüfen damit die angemeldete Rolle).
    - Ändernde Aufrufe der Stufe Instruktor nur vom steuernden Instruktor-Gerät (Kopfzeile X-Resqsim-Client) oder
      von der Zentrale – es steuert immer nur ein Gerät (relay.py).
    - Senden auf eine Kamera (WHIP bzw. WebSocket-Ingest auf deren Pfad): nur mit deren Sende-Link (?s=…, dann Cookie)
      oder als Zentrale; der Monitor-Pfad wie bisher ab Stufe Monitor. Der Sende-Link öffnet sonst nur, was das
      Publikum auch darf (die Sendeseite selbst und ihre Dateien).
    """

    def __init__(self, app: ASGIApp, settings: Settings, sessions: Sessions,
                 controls: Callable[[str | None], bool] = lambda _: True,
                 send_cam: Callable[[str], str] = lambda _: "") -> None:
        self.app = app
        self.settings = settings
        self.sessions = sessions
        self.controls = controls
        #: Sende-Link → Kamera-ID ("" wenn ungültig)
        self.send_cam = send_cam
        self._own: tuple[float, set[str]] = (0.0, set())

    def own_ips(self) -> set[str]:
        t, ips = self._own
        if time.time() - t > 30:
            ips = {"127.0.0.1", "::1", *camlib.local_ipv4()}
            self._own = (time.time(), ips)
        return ips

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
        remote = "cf-connecting-ip" in headers
        host = (scope.get("client") or ("", 0))[0]
        cookies = SimpleCookie(headers.get("cookie", ""))
        q = parse_qs(scope.get("query_string", b"").decode())
        q_key, q_tok = q.get("key", [""])[0], q.get("t", [""])[0]
        c_key = cookies[KEY_COOKIE].value if KEY_COOKIE in cookies else ""
        c_tok = cookies[AUTH_COOKIE].value if AUTH_COOKIE in cookies else ""
        q_send = q.get("s", [""])[0]
        c_send = cookies[SEND_COOKIE].value if SEND_COOKIE in cookies else ""
        send_id = (self.send_cam(q_send) if q_send else "") or (self.send_cam(c_send) if c_send else "")

        laptop = not remote and host in self.own_ips()
        tok_level = max(self.sessions.level_of(q_tok), self.sessions.level_of(c_tok))
        key_ok = bool(self.settings.access_key) and self.settings.access_key in (q_key, c_key)
        level = ADMIN if laptop else max(tok_level, VIEWER if (not remote or key_ok or send_id) else NONE)
        scope["resqsim_level"] = level      # Relay und Hub prüfen damit die angemeldete Rolle
        scope["resqsim_laptop"] = laptop
        scope["resqsim_send"] = send_id     # Kamera, für die ein gültiger Sende-Link vorliegt

        path = scope.get("path", "")
        # Adressen: „/“ = Zentrale (am Laptop bzw. mit ihrem Link), „/monitor“ = Monitor. Wer ohne Zentrale-Zugang „/“
        # öffnet (alte Lesezeichen/QR-Codes des Monitors, Tablets), landet beim Monitor.
        shown = path  # Adresse in der Adresszeile (für das Weiterleiten nach dem Merken des Schlüssels)
        if scope["type"] == "http" and path == "/":
            if level < ADMIN:
                qs = scope.get("query_string", b"").decode()
                await send({"type": "http.response.start", "status": 307,
                            "headers": [(b"location", ("/monitor" + (f"?{qs}" if qs else "")).encode()), (b"content-length", b"0")]})
                await send({"type": "http.response.body", "body": b""})
                return
            path = "/center.html"
        elif path in ("/monitor", "/monitor/"):
            path = "/index.html"
        if path != shown:
            scope = {**scope, "path": path, "raw_path": path.encode()}
        need = required_level(scope.get("method", "GET"), path)
        target = publish_target(path)
        if target == VOG_PATH:
            # voice of god: instructor level, and only from the controlling instructor device (or the center/laptop)
            if level < INSTRUCTOR:
                return await self.deny(scope, send, remote, max(level, VIEWER), INSTRUCTOR)
            if level < ADMIN and not self.controls(headers.get(CLIENT_HEADER)):
                return await self.deny(scope, send, remote, level, INSTRUCTOR, "Gesteuert wird von einem anderen Instruktor-Gerät.")
        elif target and target != MONITOR_PATH:
            # Senden auf eine Kamera: nur mit ihrem Sende-Link oder als Zentrale
            if not (level >= ADMIN or target == send_id):
                return await self.deny(scope, send, remote, max(level, VIEWER), MONITOR,
                                       "Senden nur mit dem Link dieser Kamera aus der Zentrale.")
        elif level < need:
            return await self.deny(scope, send, remote, level, need)
        if (need == INSTRUCTOR and level < ADMIN and scope["type"] == "http"
                and scope.get("method") not in ("GET", "HEAD", "OPTIONS") and not self.controls(headers.get(CLIENT_HEADER))):
            return await self.deny(scope, send, remote, level, need, "Gesteuert wird von einem anderen Instruktor-Gerät.")

        # Schlüssel aus der Adresse als Cookie merken
        set_cookies: list[str] = []
        secure = "; Secure" if remote else ""
        if q_tok and self.sessions.level_of(q_tok) and q_tok != c_tok and self.sessions.level_of(q_tok) >= self.sessions.level_of(c_tok):
            set_cookies.append(f"{AUTH_COOKIE}={q_tok}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax{secure}")
        if q_key and key_ok and q_key != c_key:
            set_cookies.append(f"{KEY_COOKIE}={q_key}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax{secure}")
        if q_send and send_id and q_send != c_send:
            set_cookies.append(f"{SEND_COOKIE}={q_send}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax{secure}")
        if scope["type"] == "websocket" or not set_cookies:
            return await self.app(scope, receive, send)
        if page_request(scope):
            # Seite ohne Schlüssel in der Adresse neu laden – er soll nicht im Verlauf oder auf dem Bildschirm stehen
            rest = {k: v for k, v in q.items() if k not in ("t", "key", "s")}
            loc = shown + ("?" + urlencode(rest, doseq=True) if rest else "")
            await send({"type": "http.response.start", "status": 303,
                        "headers": [(b"location", loc.encode()), *[(b"set-cookie", c.encode()) for c in set_cookies],
                                    (b"content-length", b"0")]})
            await send({"type": "http.response.body", "body": b""})
            return

        async def send_with_cookie(msg: dict) -> None:
            if msg["type"] == "http.response.start":
                msg.setdefault("headers", []).extend((b"set-cookie", c.encode()) for c in set_cookies)
            await send(msg)

        return await self.app(scope, receive, send_with_cookie)

    async def deny(self, scope: Scope, send: Send, remote: bool, level: int, need: int, why: str = "") -> None:
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 4401})
            return
        if page_request(scope):
            page = DENIED_PAGE if level == NONE else ADMIN_PAGE if need == ADMIN else login_page(scope.get("path", ""))
            body, status, ctype = page.encode(), 401, b"text/html; charset=utf-8"
        else:
            msg = why or ("Zugang über das Internet nur mit Zugangsschlüssel." if level == NONE
                          else f"Nicht angemeldet – nötig: {LEVEL_NAME[need]}.")
            body, status, ctype = json.dumps({"detail": msg}).encode(), 401 if level <= VIEWER else 403, b"application/json"
        await send({"type": "http.response.start", "status": status,
                    "headers": [(b"content-type", ctype), (b"content-length", str(len(body)).encode()), (b"cache-control", b"no-store")]})
        await send({"type": "http.response.body", "body": body})


DENIED_PAGE = """<!DOCTYPE html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>MJ_RESQSIM – Zugang</title><body style="font-family:system-ui;background:#16191c;color:#eee;display:grid;place-items:center;height:100vh;margin:0">
<form style="background:#22262a;padding:24px 28px;border-radius:10px;max-width:340px">
<h2 style="margin-top:0">MJ_RESQSIM</h2><p>Für den Zugriff von außen wird der Zugangsschlüssel benötigt.
Er steht in der Zentrale bzw. im geteilten Link.</p>
<input name="key" placeholder="Zugangsschlüssel" autofocus style="width:100%;padding:8px;font-size:16px;box-sizing:border-box">
<button style="margin-top:10px;padding:8px 14px;font-size:16px">Öffnen</button></form></body></html>"""
