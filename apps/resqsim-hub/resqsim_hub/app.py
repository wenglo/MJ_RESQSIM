"""FastAPI-App: Seiten, Relay, Kamera-API, Medien-Proxy zu MediaMTX, Tunnel."""
from __future__ import annotations

import asyncio
import contextlib
import html
import json
import os
import secrets
import shutil
import time
from collections.abc import Callable
from http.cookies import SimpleCookie
from typing import Any
from urllib.parse import parse_qs, urlencode

import httpx
import segno
from fastapi import Body, FastAPI, HTTPException, Request, WebSocket
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.background import BackgroundTask
from starlette.types import ASGIApp, Receive, Scope, Send

from . import cameras as camlib
from . import usbcam
from .access import (
    ADMIN,
    ADMIN_PAGE,
    AUTH_COOKIE,
    INSTRUCTOR,
    LEVEL_NAME,
    MONITOR,
    NONE,
    VIEWER,
    RateLimited,
    Sessions,
    login_page,
    page_request,
    publish_target,
    required_level,
)
from .cameras import Camera, CameraStore
from .exporter import Exporter
from .ingest import WsIngest
from .media import MONITOR_PATH, MediaServer, record_path
from .network import NetMonitor
from .recorder import SAFE_FILE, Recorder
from .relay import HubChannel, SimRelay
from .settings import DATA_DIR, WEB_DIR, Settings
from .setup_tools import EventLog, Profiles, Snapshots, client_events, diagnostics_zip, network_check, own_ip_ok, relocate, with_host
from .tunnel import Tunnel, post_webhook, share_links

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
        if target and target != MONITOR_PATH:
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


def create_app(settings: Settings) -> FastAPI:
    store = CameraStore(DATA_DIR / "cameras.json")
    media = MediaServer(settings, DATA_DIR)
    hub = HubChannel()
    #: Zugang: PIN und Sitzungs-Schlüssel (access.py); läuft nie ab, solange Monitor oder Instruktor verbunden sind
    sessions = Sessions(DATA_DIR / "session.json", busy=lambda: relay.busy())
    reach = camlib.Reachability()
    ingest = WsIngest(settings.ffmpeg, settings.rtsp_port, DATA_DIR / "ingest.log")
    started_at = time.time()
    events = EventLog()
    snaps = Snapshots(settings.ffmpeg, settings.rtsp_port)
    profiles = Profiles(DATA_DIR / "profiles")
    #: zuletzt geladenes Aufbau-Profil (Anzeige in der Zentrale)
    active_profile: dict[str, Any] = {"id": None, "name": None}
    #: Netzwerk (Router, WLAN des Laptops, Geräte im Netz) – misst laufend im Hintergrund, siehe network.py
    netmon = NetMonitor()

    async def push_recording() -> None:
        st = recorder.status()
        await hub.set_status(recording={"active": recorder.active, **(st or {})} if st else {"active": False})

    recorder = Recorder(DATA_DIR / "recordings", settings.ffmpeg, settings.rtsp_port, push_recording)

    async def push_exports() -> None:
        # nur laufende und kürzlich beendete Aufträge
        recent = [j for j in exporter.job_list() if j["state"] == "running" or time.time() - j["created"] < 3600]
        await hub.set_status(exports=recent)

    exporter = Exporter(recorder, settings.ffmpeg, push_exports)

    # Einstellungen (data/settings.json): automatisches Löschen nach X Tagen (0 = nie)
    prefs_file = DATA_DIR / "settings.json"
    prefs: dict[str, Any] = {"retention_days": 30}
    if prefs_file.exists():
        with contextlib.suppress(Exception):
            prefs.update(json.loads(prefs_file.read_text(encoding="utf-8")))

    async def cleanup_once() -> list[str]:
        removed = []
        for sess in recorder.expired(int(prefs.get("retention_days") or 0)):
            if (hub.stage.get("replay") or {}).get("rec") == sess.id:
                await hub.set_stage({"mode": "live"})
            recorder.delete(sess.id)
            removed.append(sess.title)
            print(f"[aufräumen] gelöscht (älter als {prefs['retention_days']} Tage): {sess.title}")
        return removed

    async def cleanup_loop() -> None:
        await asyncio.sleep(20)  # erst nach dem Fertigstellen unterbrochener Aufnahmen
        while True:
            with contextlib.suppress(Exception):
                await cleanup_once()
            await asyncio.sleep(3600)
    relay = SimRelay(on_snapshot=recorder.ingest_snapshot, check_pin=lambda who, pin: sessions.check_pin(who, pin) is not None)

    last_ctl: list[str | None] = [None]

    async def push_control() -> None:
        """Wer steuert? → Zentrale (live über /hub); Wechsel ins Ereignisprotokoll"""
        info = relay.control_info()
        if info != hub.status.get("control"):
            await hub.set_status(control=info)
        if relay.ctl_id != last_ctl[0]:
            last_ctl[0] = relay.ctl_id
            events.add("info", f"Instruktor-Steuerung: {info['device']} · {info['ip']}" if info else "Instruktor-Steuerung frei")

    relay.on_control = push_control

    # ───────── Wer ist verbunden? (Zentrale, Kopfzeilen) ─────────
    def presence() -> dict[str, int]:
        counts: dict[str, int] = {}
        for c in [*relay.clients(), *hub.page_clients()]:
            if c["role"] == "viewer":  # das Publikum liest zusätzlich den Monitor-Zustand mit – nicht doppelt zählen
                continue
            role = "monitor" if c["role"] == "device" else c["role"]
            counts[role] = counts.get(role, 0) + 1
        return counts

    seen_clients: dict[tuple, dict[str, Any]] = {}

    async def push_presence() -> None:
        nonlocal seen_clients
        seen_clients = client_events(events, seen_clients, [*relay.clients(), *hub.page_clients()])
        p = presence()
        if p != hub.status.get("presence"):
            await hub.set_status(presence=p)

    relay.on_change = push_presence
    hub.on_change = push_presence
    http = httpx.AsyncClient(timeout=httpx.Timeout(15, read=None))
    tasks: list[asyncio.Task] = []

    async def on_tunnel_url(url: str | None, error: str | None) -> None:
        links = share_links(url, settings.access_key, sessions.public()["tokens"]) if url else None
        await hub.set_status(tunnel={"url": url, "links": links, "enabled": tunnel.active, "error": error})
        if url:
            events.add("ok", "Öffentlicher Zugang läuft")
        elif error:
            events.add("bad", f"Öffentlicher Zugang gestört: {error}")
        if url:
            print(f"\n[tunnel] Öffentlich erreichbar: {url}")
            print(f"[tunnel] Publikum:   {links['audience']}")
            print(f"[tunnel] Instruktor: {links['instructor']}\n")
            if settings.url_webhook:
                await post_webhook(settings.url_webhook,
                                   f"MJ_RESQSIM ist online.\nPublikum: {links['audience']}\n"
                                   f"Instruktor: {links['instructor']}")

    # Tunnel nur auf Wunsch: per Knopf in der Zentrale oder gleich beim Start (--tunnel / RESQSIM_TUNNEL=1)
    tunnel = Tunnel(settings.cloudflared, settings.port, DATA_DIR, on_tunnel_url)

    async def push_cameras() -> None:
        await hub.set_status(cameras=[c.public() for c in store.cameras])

    async def apply_cameras() -> None:
        media.write_config(store.cameras)
        await media.sync_paths()
        await push_cameras()

    def source_name(path: str) -> str | None:
        if path == MONITOR_PATH:
            return "Bild vom Monitor"
        c = store.get(path)
        return (f"Mikrofon „{c.name}“" if c.is_mic else f"Kamera „{c.name}“") if c else None

    async def reach_loop() -> None:
        dead: set[str] = set()
        while True:
            with contextlib.suppress(Exception):
                await reach.run_once(store.cameras)
                summ = reach.summary()
                for cid, r in summ.items():
                    no = r["samples"] >= 2 and r["last_ms"] is None and r["avg_ms"] is None
                    if no and cid not in dead and (c := store.get(cid)):
                        events.add("bad", f"Kamera „{c.name}“ antwortet nicht")
                    if not no and cid in dead and (c := store.get(cid)):
                        events.add("ok", f"Kamera „{c.name}“ antwortet wieder")
                    (dead.add if no else dead.discard)(cid)
            await asyncio.sleep(5)

    async def status_loop() -> None:
        last: Any = None
        ready: dict[str, bool] = {}
        restarts = 0
        while True:
            st = await media.paths_status()
            if st != last:
                last = st
                for path, v in st.items():
                    name = source_name(path)
                    if not name or ready.get(path) == v["ready"]:
                        continue
                    if v["ready"]:
                        events.add("ok", f"{name} live")
                    elif path in ready:
                        events.add("bad", f"{name}: kein Signal")
                    ready[path] = v["ready"]
                for path in set(ready) - set(st):
                    ready.pop(path, None)
                await hub.set_status(streams=st)
            if media.restarts != restarts:
                restarts = media.restarts
                events.add("warn", "Medienserver neu gestartet")
            await asyncio.sleep(2)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        media.write_config(store.cameras)
        hub.status.update(
            cameras=[c.public() for c in store.cameras], streams={},
            tunnel={"url": None, "links": None, "enabled": settings.tunnel},
            tools={"ffmpeg": bool(settings.ffmpeg), "mediamtx": bool(settings.mediamtx), "cloudflared": bool(settings.cloudflared)},
        )
        hub.status["recording"] = {"active": False}
        hub.status["presence"] = {}
        events.add("info", f"Hub gestartet · Port {settings.port}")
        tasks.append(asyncio.create_task(recorder.recover()))
        tasks.append(asyncio.create_task(cleanup_loop()))
        tasks.append(asyncio.create_task(media.supervise()))
        tasks.append(asyncio.create_task(status_loop()))
        tasks.append(asyncio.create_task(reach_loop()))
        tasks.append(asyncio.create_task(netmon.run()))
        if settings.tunnel:
            await tunnel.start()
        yield
        if recorder.active:  # Dateien sauber schließen; fertiggestellt wird beim nächsten Start
            with contextlib.suppress(Exception):
                await recorder.stop()
        tunnel.stop()
        media.stop()
        for t in tasks:
            t.cancel()
        await http.aclose()

    app = FastAPI(title="MJ_RESQSIM Hub", lifespan=lifespan, docs_url=None, redoc_url=None)

    # ───────── WebSockets ─────────
    @app.websocket("/sim")
    async def ws_sim(ws: WebSocket) -> None:
        await relay.handle(ws)

    @app.websocket("/hub")
    async def ws_hub(ws: WebSocket) -> None:
        await hub.handle(ws)

    @app.websocket("/media/ingest/{path}")
    async def ws_ingest(ws: WebSocket, path: str) -> None:
        """Monitor-Spiegelung über den Tunnel (WebRTC kommt von außen nicht durch) – siehe ingest.py."""
        cam = store.get(path)
        if path == MONITOR_PATH:
            await ingest.handle(ws, path)
        elif cam and cam.kind == "browser":
            # Kamera eines anderen Geräts über den Tunnel: flüssiger und schärfer als die Monitor-Spiegelung
            await ingest.handle(ws, path, fps=25, kbps=2500)
        else:
            await ws.close(code=4404)

    # ───────── Info / Bühne ─────────
    @app.get("/api/info")
    async def info(request: Request) -> dict[str, Any]:
        level = request.scope.get("resqsim_level", VIEWER)
        return {
            "remote": "cf-connecting-ip" in request.headers,
            "lan": [f"http://{ip}:{settings.port}" for ip in camlib.local_ipv4()],
            "accessKey": settings.access_key if level >= ADMIN and "cf-connecting-ip" not in request.headers else None,
            "level": LEVEL_NAME[level],
            "laptop": bool(request.scope.get("resqsim_laptop")),  # Seite läuft am Laptop selbst (USB-Kameras nur dort)
            **hub.snapshot(level),
        }

    # ───────── Zugang: PIN, Sitzung (access.py) ─────────
    @app.post("/api/login")
    async def login(request: Request, body: dict[str, Any] = Body(...)) -> Response:
        who = request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "")
        try:
            token = sessions.check_pin(who, str(body.get("pin") or ""))
        except RateLimited as e:
            raise HTTPException(429, str(e)) from None
        if not token:
            raise HTTPException(401, "PIN falsch – sie steht in der Zentrale unter „Geräte verbinden“.")
        secure = "; Secure" if "cf-connecting-ip" in request.headers else ""
        r = JSONResponse({"ok": True})
        r.headers.append("set-cookie", f"{AUTH_COOKIE}={token}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax{secure}")
        events.add("info", f"Instruktor per PIN angemeldet · {who}")
        return r

    @app.post("/api/logout")
    async def logout() -> Response:
        r = JSONResponse({"ok": True})
        r.headers.append("set-cookie", f"{AUTH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")
        return r

    @app.post("/api/access/renew")
    async def access_renew() -> dict[str, Any]:
        """„Neue Sitzung“: neue PIN und Schlüssel – alle Geräte außer dem Laptop müssen sich neu anmelden."""
        sessions.renew()
        n = await relay.kick() + await hub.kick()
        # Sende-Links der Kameras anderer Geräte gelten ebenfalls nicht mehr
        for c in store.cameras:
            if c.kind == "browser":
                c.send_token = secrets.token_urlsafe(18)
        store.save()
        t = dict(hub.status.get("tunnel") or {})
        if t.get("url"):
            t["links"] = share_links(t["url"], settings.access_key, sessions.public()["tokens"])
            await hub.set_status(tunnel=t)
        events.add("warn", "Neue Sitzung – alle Geräte abgemeldet, neue PIN")
        return {**sessions.public(), "kicked": n}

    @app.post("/api/control/release")
    async def control_release() -> dict[str, Any]:
        """Zentrale: Steuerung entziehen – das Gerät sieht nur noch zu; übernehmen geht dann wieder (frei, ohne PIN)."""
        if not await relay.release():
            raise HTTPException(409, "Kein Instruktor-Gerät steuert gerade.")
        events.add("warn", "Instruktor-Steuerung von der Zentrale entzogen")
        return {"ok": True}

    @app.post("/api/stage")
    async def set_stage(patch: dict[str, Any] = Body(...)) -> dict[str, Any]:
        return await hub.set_stage(patch)

    @app.get("/api/qr/{which}.svg")
    async def qr(which: str, base: str | None = None) -> Response:
        """QR-Code für einen der Zugangslinks: öffentlich (Tunnel) oder – mit ?base= – für eine eigene LAN-Adresse."""
        if base:
            if base not in [f"http://{ip}:{settings.port}" for ip in camlib.local_ipv4()]:
                raise HTTPException(400, "unbekannte Adresse")
            links = share_links(base, None, sessions.public()["tokens"])
        else:
            links = (hub.status.get("tunnel") or {}).get("links") or {}
        if which not in links:
            raise HTTPException(404, "Kein Tunnel aktiv")
        svg = segno.make(links[which], error="m").svg_inline(scale=6, dark="#000", light="#fff", border=4, omitsize=True)
        return Response(svg, media_type="image/svg+xml")

    # ───────── Zentrale: Gesamtstatus ─────────
    @app.get("/api/system")
    async def system(request: Request) -> dict[str, Any]:
        return system_info("cf-connecting-ip" in request.headers)

    def system_info(remote: bool, with_access: bool = True) -> dict[str, Any]:
        clients = sorted([c for c in [*relay.clients(), *hub.page_clients()] if c["role"] != "viewer"],
                         key=lambda c: c["since"])
        return {
            "hub": {"started_ms": int(started_at * 1000), "port": settings.port,
                    "lan": [f"http://{ip}:{settings.port}" for ip in camlib.local_ipv4()]},
            "accessKey": None if remote else settings.access_key,
            "tools": hub.status.get("tools"),
            "media": {"available": media.available, "running": media.running, "restarts": media.restarts,
                      "started_ms": int(media.started_at * 1000) if media.started_at else None},
            "tunnel": {**(hub.status.get("tunnel") or {}), "running": tunnel.running, "active": tunnel.active,
                       "restarts": tunnel.restarts},
            "recording": hub.status.get("recording"),
            "disk": recorder.disk(),
            "settings": prefs,
            "presence": presence(),
            "clients": [{**c, "role": "monitor" if c["role"] == "device" else c["role"]} for c in clients],
            "cameras": [c.public() for c in store.cameras],
            "streams": media.stats,
            "reach": reach.summary(),
            "ingest": ingest.status(),
            "stage": hub.stage,
            "events": events.list(),
            "profile": active_profile,
            "net": netmon.snapshot(store.cameras, clients),
            "access": sessions.public() if with_access else None,  # PIN und Schlüssel nie ins Diagnosepaket
            # USB-Kamera ohne Bild: welche Programme laut Windows gerade eine Kamera verwenden (Teams, Zoom …)
            "camera_users": usbcam.camera_users() if any(c.kind == "usb" for c in store.cameras) else [],
        }

    # ───────── Zentrale: Diagnose ─────────
    @app.get("/api/system/netcheck")
    async def netcheck() -> dict[str, Any]:
        t = hub.status.get("tunnel") or {}
        res = await network_check(camlib.local_ipv4(), store.cameras, reach.summary(),
                                  [*relay.clients(), *hub.page_clients()], tunnel.active, t.get("url"))
        netmon.refresh()
        return res

    @app.get("/api/system/diagnostics.zip")
    async def diagnostics() -> Response:
        info = system_info(True, with_access=False)  # ohne Zugangsschlüssel, PIN und Sitzungs-Schlüssel
        data = await run_in_threadpool(diagnostics_zip, DATA_DIR, info, events.list(200), [c.public() for c in store.cameras])
        name = time.strftime("resqsim-diagnose-%Y%m%d-%H%M.zip")
        return Response(data, media_type="application/zip", headers={"content-disposition": f'attachment; filename="{name}"'})

    @app.post("/api/system/access-key/renew")
    async def renew_key(request: Request) -> dict[str, Any]:
        if "cf-connecting-ip" in request.headers:
            raise HTTPException(403, "Nur am Laptop bzw. im lokalen Netz möglich.")
        if os.environ.get("RESQSIM_ACCESS_KEY"):
            raise HTTPException(409, "Der Schlüssel ist in der .env-Datei festgelegt (RESQSIM_ACCESS_KEY) – dort ändern.")
        settings.access_key = secrets.token_urlsafe(9)
        (DATA_DIR / "access_key.txt").write_text(settings.access_key, encoding="utf-8")
        t = dict(hub.status.get("tunnel") or {})
        if t.get("url"):
            t["links"] = share_links(t["url"], settings.access_key, sessions.public()["tokens"])
            await hub.set_status(tunnel=t)
        events.add("warn", "Zugangsschlüssel erneuert – alte Links gelten nicht mehr")
        return {"accessKey": settings.access_key}

    @app.post("/api/identify")
    async def identify(body: dict[str, Any] = Body(...)) -> dict[str, int]:
        """Ein Gerät kurz aufleuchten lassen (Monitor oder Publikum), um es im Raum zu finden."""
        role = str(body.get("role") or "")
        msg = {"identify": {"role": role, "s": 5}}
        if role == "monitor":
            n = await relay.send_devices(msg)
        elif role == "audience":
            n = await hub.send_pages("audience", msg)
        else:
            raise HTTPException(400, "Nur Monitor oder Publikum.")
        if not n:
            raise HTTPException(409, "Kein Gerät verbunden.")
        return {"sent": n}

    @app.post("/api/sync/flash")
    async def sync_flash(body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        """Abgleich: der Monitor blinkt einige Sekunden schwarz/weiß in unregelmäßigem Takt – auf dem Display (die Kamera
        filmt es) und im Spiegelbild. Die Zentrale vergleicht beide Bilder und misst so, wie viel später die Kamera ist."""
        secs = max(4, min(20, int(body.get("s") or 10)))
        n = await relay.send_devices({"flash": {"s": secs, "seed": secrets.randbelow(1 << 30)}})
        if not n:
            raise HTTPException(409, "Kein Monitor verbunden.")
        return {"sent": n, "s": secs}

    @app.post("/api/system/media/restart")
    async def media_restart() -> dict[str, bool]:
        if not media.available:
            raise HTTPException(409, "MediaMTX ist nicht installiert.")
        if recorder.active:
            raise HTTPException(409, "Während einer Aufnahme nicht möglich – erst stoppen.")
        media.restart()
        return {"ok": True}

    @app.post("/api/system/tunnel/start")
    async def tunnel_start() -> dict[str, bool]:
        if not settings.cloudflared and not shutil.which("npx"):
            raise HTTPException(409, "cloudflared ist nicht installiert (winget install Cloudflare.cloudflared).")
        if await tunnel.start():
            await hub.set_status(tunnel={"url": None, "links": None, "enabled": True, "error": None})
        return {"ok": True}

    @app.post("/api/system/tunnel/stop")
    async def tunnel_stop() -> dict[str, bool]:
        tunnel.stop()
        await hub.set_status(tunnel={"url": None, "links": None, "enabled": False, "error": None})
        return {"ok": True}

    @app.post("/api/system/tunnel/restart")
    async def tunnel_restart() -> dict[str, bool]:
        if not tunnel.restart():
            raise HTTPException(409, "Tunnel läuft gerade nicht.")
        return {"ok": True}

    # ───────── Aufnahme & Marker ─────────
    def rec_error(e: Exception) -> HTTPException:
        if isinstance(e, KeyError):
            return HTTPException(404, "Unbekannte Aufnahme")
        return HTTPException(409 if isinstance(e, RuntimeError) else 400, str(e))

    @app.get("/api/recording")
    async def recording_current() -> dict[str, Any]:
        s = recorder.current
        return {"active": recorder.active, "status": recorder.status(), "disk": recorder.disk(),
                "markers": [m.__dict__ for m in s.markers] if s else []}

    @app.post("/api/recording/start")
    async def recording_start(body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        streams = hub.status.get("streams") or {}
        sources = []
        if (streams.get("monitor") or {}).get("ready"):
            sources.append(("monitor", "Monitor", "monitor"))
        for c in store.cameras:
            if (streams.get(c.id) or {}).get("ready"):
                sources.append((c.id, c.name, record_path(c), c.is_mic))
        try:
            s = await recorder.start(str(body.get("title") or ""), sources)
        except Exception as e:
            raise rec_error(e) from e
        return s.summary()

    @app.post("/api/recording/stop")
    async def recording_stop() -> dict[str, Any]:
        try:
            return (await recorder.stop()).summary()
        except Exception as e:
            raise rec_error(e) from e

    @app.post("/api/recording/marker")
    async def recording_marker(body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        try:
            m = await recorder.add_marker(None, str(body.get("label") or ""), str(body.get("level") or "info"))
        except Exception as e:
            raise rec_error(e) from e
        return m.__dict__

    @app.get("/api/recordings")
    async def recordings_list() -> dict[str, Any]:
        days = int(prefs.get("retention_days") or 0)
        items = recorder.list()
        for it in items:
            it["expires_ms"] = it["started_ms"] + days * 86400_000 if days > 0 and not it["library"] else None
            with contextlib.suppress(Exception):
                it["size_mb"] = recorder.size_mb(it["id"])
        return {"items": items, "disk": recorder.disk(), "retention_days": days}

    @app.get("/api/settings")
    async def get_settings() -> dict[str, Any]:
        return prefs

    @app.patch("/api/settings")
    async def patch_settings(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if "retention_days" in body:
            try:
                d = int(body["retention_days"])
            except (TypeError, ValueError):
                raise HTTPException(400, "Bitte eine Zahl (Tage) angeben.") from None
            if not 0 <= d <= 3650:
                raise HTTPException(400, "0 (nie) bis 3650 Tage.")
            prefs["retention_days"] = d
        prefs_file.write_text(json.dumps(prefs, indent=2), encoding="utf-8")
        removed = await cleanup_once()
        return {**prefs, "removed": removed}

    # ───────── Export ─────────
    @app.post("/api/recordings/{sid}/export")
    async def export_start(sid: str, body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        try:
            aud = body.get("audio")
            if isinstance(aud, str):
                aud = [x for x in aud.split(",") if x]
            job = exporter.start(sid, body.get("scene") or None,
                                 [str(t) for t in body.get("tracks") or []] or None,
                                 [str(x) for x in aud] if isinstance(aud, list) else None)
        except Exception as e:
            raise rec_error(e) from e
        await push_exports()
        return job.__dict__

    @app.get("/api/recordings/{sid}/exports")
    async def export_list(sid: str) -> dict[str, Any]:
        try:
            return {"files": exporter.list_files(sid), "jobs": exporter.job_list(sid)}
        except Exception as e:
            raise rec_error(e) from e

    @app.get("/api/recordings/{sid}/exports/{name}")
    async def export_file(sid: str, name: str) -> FileResponse:
        if not SAFE_FILE.match(name):
            raise HTTPException(400, "ungültiger Dateiname")
        try:
            f = recorder.dir(sid) / "exports" / name
        except Exception as e:
            raise rec_error(e) from e
        if not f.exists():
            raise HTTPException(404, "Datei nicht (mehr) vorhanden")
        return FileResponse(f, media_type="video/mp4", filename=name)

    @app.delete("/api/recordings/{sid}/exports/{name}")
    async def export_delete(sid: str, name: str) -> dict[str, bool]:
        if not SAFE_FILE.match(name):
            raise HTTPException(400, "ungültiger Dateiname")
        (recorder.dir(sid) / "exports" / name).unlink(missing_ok=True)
        return {"ok": True}

    @app.post("/api/exports/{job_id}/cancel")
    async def export_cancel(job_id: str) -> dict[str, bool]:
        await exporter.cancel(job_id)
        return {"ok": True}

    @app.get("/api/recordings/{sid}")
    async def recording_get(sid: str) -> dict[str, Any]:
        try:
            s = recorder.load(sid)
        except Exception as e:
            raise rec_error(e) from e
        from dataclasses import asdict
        return {**asdict(s), "summary": s.summary()}

    @app.patch("/api/recordings/{sid}")
    async def recording_patch(sid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            s = recorder.load(sid)
        except Exception as e:
            raise rec_error(e) from e
        if "title" in body:
            s.title = str(body["title"]).strip()[:80] or s.title
        if "library" in body:
            s.library = bool(body["library"])
        if "description" in body:
            s.description = str(body["description"]).strip()[:500]
        recorder.save(s)
        await push_recording()
        return s.summary()

    @app.delete("/api/recordings/{sid}")
    async def recording_delete(sid: str) -> dict[str, bool]:
        try:
            recorder.delete(sid)
        except Exception as e:
            raise rec_error(e) from e
        if (hub.stage.get("replay") or {}).get("rec") == sid:
            await hub.set_stage({"mode": "live"})
        return {"ok": True}

    @app.post("/api/recordings/{sid}/markers")
    async def recording_add_marker(sid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            m = await recorder.add_marker(sid, str(body.get("label") or ""), str(body.get("level") or "info"),
                                          t=int(body["t"]) if body.get("t") is not None else None)
        except Exception as e:
            raise rec_error(e) from e
        return m.__dict__

    @app.delete("/api/recordings/{sid}/markers/{mid}")
    async def recording_delete_marker(sid: str, mid: str) -> dict[str, bool]:
        try:
            await recorder.delete_marker(sid, mid)
        except Exception as e:
            raise rec_error(e) from e
        return {"ok": True}

    @app.post("/api/recordings/{sid}/scenes")
    async def scene_add(sid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            return recorder.add_scene(sid, str(body.get("title") or ""), body.get("start_s", 0), body.get("end_s", 0)).__dict__
        except Exception as e:
            raise rec_error(e) from e

    @app.patch("/api/recordings/{sid}/scenes/{scid}")
    async def scene_patch(sid: str, scid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            return recorder.update_scene(sid, scid, body).__dict__
        except Exception as e:
            raise rec_error(e) from e

    @app.delete("/api/recordings/{sid}/scenes/{scid}")
    async def scene_delete(sid: str, scid: str) -> dict[str, bool]:
        try:
            recorder.delete_scene(sid, scid)
        except Exception as e:
            raise rec_error(e) from e
        return {"ok": True}

    @app.post("/api/recordings/{sid}/scenes/order")
    async def scene_order(sid: str, ids: list[str] = Body(...)) -> dict[str, bool]:
        try:
            recorder.order_scenes(sid, [str(i) for i in ids])
        except Exception as e:
            raise rec_error(e) from e
        return {"ok": True}

    @app.get("/api/recordings/{sid}/files/{name}")
    async def recording_file(sid: str, name: str) -> FileResponse:
        if not SAFE_FILE.match(name):
            raise HTTPException(400, "ungültiger Dateiname")
        try:
            f = recorder.dir(sid) / name
        except Exception as e:
            raise rec_error(e) from e
        if not f.exists():
            raise HTTPException(404, "Datei nicht (mehr) vorhanden")
        return FileResponse(f, media_type="video/mp4")

    # ───────── Kameras ─────────
    @app.get("/api/cameras")
    async def list_cameras() -> list[dict[str, Any]]:
        return [c.public() for c in store.cameras]

    @app.get("/api/audio-devices")
    async def audio_devices() -> list[dict[str, str]]:
        """Aufnahmegeräte des Laptops (Funkempfänger, USB-Mikrofone, eingebautes Mikrofon)."""
        used = {c.device: c.name for c in store.cameras if c.is_mic}
        used.update({c.audio_device: c.name for c in store.cameras if c.kind == "usb" and c.audio_device})
        return [{**d, "used_by": used.get(d["device"], "")} for d in await run_in_threadpool(camlib.list_audio_devices, settings.ffmpeg)]

    def only_laptop(request: Request) -> None:
        """Geräte des Laptops (USB-Kameras) nur am Laptop selbst – nicht über einen Zentrale-Link von einem anderen Gerät."""
        if not request.scope.get("resqsim_laptop"):
            raise HTTPException(403, "USB-Kameras lassen sich nur am Laptop mit MJ_RESQSIM selbst einrichten – "
                                     "eine Kamera an diesem Gerät gehört nicht dazu.")

    # ───────── Kamera eines anderen Geräts (sendet über den Browser, camera.html) ─────────
    def send_cam(value: str) -> str:
        """Sende-Link „<kamera>.<schlüssel>“ → Kamera-ID, sonst ""."""
        cid, _, tok = value.partition(".")
        c = store.get(cid)
        if c and c.kind == "browser" and c.send_token and tok and secrets.compare_digest(tok.encode(), c.send_token.encode()):
            return c.id
        return ""

    def send_links(c: Camera) -> dict[str, str | None]:
        q = f"/camera.html?s={c.id}.{c.send_token}"
        lan = next((u for u in [f"http://{ip}:{settings.port}" for ip in camlib.local_ipv4()] if "//192.168.56." not in u), None)
        url = (hub.status.get("tunnel") or {}).get("url")
        return {"public": f"{url}{q}" if url else None, "lan": f"{lan}{q}" if lan else None}

    @app.get("/api/sender")
    async def sender(request: Request) -> dict[str, Any]:
        """Sendeseite: für welche Kamera gilt der Sende-Link dieses Geräts?"""
        c = store.get(str(request.scope.get("resqsim_send") or ""))
        if not c:
            raise HTTPException(401, "Kein gültiger Sende-Link – den Link bzw. QR-Code der Kamera in der Zentrale öffnen.")
        return {"id": c.id, "name": c.name}

    @app.get("/api/cameras/{cam_id}/send-link")
    async def send_link(cam_id: str) -> dict[str, Any]:
        """Zentrale: Sende-Link der Kamera – öffentlich (https, Browser geben die Kamera nur so frei) und lokal."""
        c = store.get(cam_id)
        if not c or c.kind != "browser":
            raise HTTPException(404, "Keine Kamera eines anderen Geräts")
        return send_links(c)

    @app.get("/api/cameras/{cam_id}/send-qr.svg")
    async def send_qr(cam_id: str, scope: str = "public") -> Response:
        c = store.get(cam_id)
        if not c or c.kind != "browser":
            raise HTTPException(404, "Keine Kamera eines anderen Geräts")
        url = send_links(c).get("public" if scope == "public" else "lan")
        if not url:
            raise HTTPException(404, "Öffentlicher Zugang läuft nicht")
        svg = segno.make(url, error="m").svg_inline(scale=6, dark="#000", light="#fff", border=4, omitsize=True)
        return Response(svg, media_type="image/svg+xml")

    @app.get("/api/video-devices")
    async def video_devices(request: Request) -> list[dict[str, str]]:
        """USB-Kameras und Capture-Sticks am Laptop – nur am Laptop selbst (seine Kamera schaltet niemand aus der Ferne ein)."""
        only_laptop(request)
        used = {c.device: c.name for c in store.cameras if c.kind == "usb"}
        return [{**d, "used_by": used.get(d["device"], "")} for d in await run_in_threadpool(usbcam.list_video_devices, settings.ffmpeg)]

    @app.get("/api/cameras/discover")
    async def discover() -> list[dict[str, Any]]:
        known = {c.ip for c in store.cameras}
        found = await run_in_threadpool(camlib.discover)
        for d in found:
            d["known"] = d["host"] in known
        return found

    @app.post("/api/cameras/probe")
    async def probe(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        ip = str(body.get("ip", "")).strip()
        if not ip:
            raise HTTPException(400, "IP-Adresse fehlt")
        port = int(body.get("port") or 80)
        user, pw = str(body.get("user", "")), str(body.get("password", ""))
        if not pw and body.get("id"):  # bestehende Kamera erneut abfragen: gespeichertes Passwort verwenden
            old = store.get(str(body["id"]))
            pw = old.password if old else ""
        try:
            res = await run_in_threadpool(camlib.probe_onvif, ip, port, user, pw)
        except Exception as e:
            raise HTTPException(502, str(e) if isinstance(e, RuntimeError) else f"ONVIF-Abfrage fehlgeschlagen: {e}") from e
        for p in res["profiles"]:
            if p.get("uri"):
                p["uri"] = camlib.strip_credentials(p["uri"])
        return res

    @app.post("/api/cameras")
    async def save_camera(request: Request, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        """Kamera anlegen/ändern. ONVIF: ip, port, user, password (+ optional live/record-Profil-URIs aus probe).
        RTSP direkt: kind='rtsp', rtsp_live (und optional rtsp_record)."""
        kind = str(body.get("kind") or "onvif")
        prev = store.get(str(body.get("id") or ""))
        if kind == "usb" or (prev and prev.kind == "usb"):
            only_laptop(request)  # USB-Kamera einrichten/ändern nur am Laptop selbst
        try:
            cam_id = str(body.get("id") or "") or store.free_id(mic=kind == "mic")
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        old = store.get(cam_id)
        pw = str(body.get("password") or (old.password if old else ""))
        user = str(body.get("user") or "")
        cam = Camera(id=cam_id, name=str(body.get("name") or (old.name if old else "") or f"Kamera {cam_id[3:]}"),
                     kind=kind, ip=str(body.get("ip") or ""), onvif_port=int(body.get("port") or 80), user=user, password=pw,
                     delay_ms=old.delay_ms if old else 0)
        try:
            if kind == "onvif":
                res = await run_in_threadpool(camlib.probe_onvif, cam.ip, cam.onvif_port, user, pw)
                live = str(body.get("live") or res["live"]["uri"])
                rec = str(body.get("record") or res["record"]["uri"])
                cam.info = res["info"]
                cam.rtsp_live = camlib.with_credentials(live, user, pw)
                cam.rtsp_record = camlib.with_credentials(rec, user, pw)
            elif kind == "rtsp":
                live = str(body.get("rtsp_live") or "")
                if not live.startswith("rtsp"):
                    raise HTTPException(400, "RTSP-Adresse fehlt")
                cam.rtsp_live = camlib.with_credentials(live, user, pw)
                cam.rtsp_record = camlib.with_credentials(str(body.get("rtsp_record") or live), user, pw)
            elif kind == "test":
                cam.info = {"model": "Testbild (ffmpeg)"}
            elif kind == "browser":
                # Kamera eines anderen Geräts: sendet über den Browser; der Sende-Link bleibt beim Ändern gültig
                cam.send_token = old.send_token if old and old.kind == "browser" and old.send_token else secrets.token_urlsafe(18)
                cam.info = {"model": "Kamera eines anderen Geräts"}
            elif kind == "usb":
                if not settings.ffmpeg:
                    raise HTTPException(400, "ffmpeg fehlt – ohne ffmpeg keine USB-Kamera.")
                cam.device = str(body.get("device") or (old.device if old else ""))
                cam.res = str(body.get("res") or (old.res if old else "") or "720p")
                if cam.res not in usbcam.RESOLUTIONS:
                    raise HTTPException(400, "Auflösung: 720p oder 1080p")
                cam.audio_device = str(body.get("audio_device") if "audio_device" in body else (old.audio_device if old else ""))
                devs = await run_in_threadpool(usbcam.list_video_devices, settings.ffmpeg)
                dev = next((d for d in devs if d["device"] == cam.device), None)
                if not dev:
                    raise HTTPException(400, "USB-Kamera nicht gefunden – angesteckt?")
                if any(c.kind == "usb" and c.device == cam.device and c.id != cam_id for c in store.cameras):
                    raise HTTPException(400, "Diese USB-Kamera ist schon eingerichtet.")
                if cam.audio_device:
                    auds = await run_in_threadpool(camlib.list_audio_devices, settings.ffmpeg)
                    if not any(a["device"] == cam.audio_device for a in auds):
                        raise HTTPException(400, "Mikrofon nicht gefunden – angesteckt?")
                ref = usbcam.device_ref(devs, cam.device)
                mode = None
                if old and old.kind == "usb" and old.device == cam.device and old.res == cam.res and old.capture.get("w"):
                    mode = {k: v for k, v in old.capture.items() if k != "ref"}  # nur umbenannt/Ton geändert: Format bleibt
                if not mode:
                    # Kamera läuft schon (gleiche Kamera, neue Auflösung): kurz anhalten, sonst ist sie für die Abfrage belegt
                    if old and old.kind == "usb":
                        store.remove(cam_id)
                        await apply_cameras()
                        await asyncio.sleep(1.5)
                    mode = usbcam.pick_mode(await run_in_threadpool(usbcam.list_modes, settings.ffmpeg, ref), usbcam.RESOLUTIONS[cam.res])
                if not mode:
                    if old:
                        store.upsert(old)
                        await apply_cameras()
                    raise HTTPException(400, f"„{dev['name']}“ meldet kein nutzbares Bildformat – von einem anderen Programm belegt "
                                             "(Teams, Zoom, Kamera-App)? Dort schließen und erneut versuchen.")
                cam.capture = {**mode, "ref": ref}
                encoder, hint = await run_in_threadpool(usbcam.encoder_info, settings.ffmpeg)
                if not body.get("name") and not old:
                    cam.name = dev["name"][:40]
                cam.info = {"model": dev["name"], "mode": usbcam.mode_text(mode), "encoder": encoder,
                            **({"encoder_hint": hint} if hint else {})}
            elif kind == "mic":
                cam.device = str(body.get("device") or (old.device if old else ""))
                cam.channel = str(body.get("channel") if "channel" in body else (old.channel if old else ""))
                if cam.channel not in ("", "left", "right"):
                    raise HTTPException(400, "Kanal: beide, links oder rechts")
                devs = await run_in_threadpool(camlib.list_audio_devices, settings.ffmpeg)
                dev = next((d for d in devs if d["device"] == cam.device), None)
                if not dev:
                    raise HTTPException(400, "Aufnahmegerät nicht gefunden – Empfänger angesteckt?")
                if not body.get("name") and not old:
                    cam.name = f"Mikrofon {cam_id[3:]}"
                cam.info = {"model": dev["name"]}
            store.upsert(cam)
        except HTTPException:
            raise
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        except Exception as e:
            raise HTTPException(502, f"Kamera nicht erreichbar: {e}") from e
        await apply_cameras()
        events.add("info", f"{'Mikrofon' if cam.is_mic else 'Kamera'} „{cam.name}“ {'geändert' if old else 'hinzugefügt'}")
        if cam.info.get("encoder_hint"):
            events.add("info", f"Tipp (das Bild läuft trotzdem): {cam.info['encoder_hint']}")
        return cam.public()

    @app.patch("/api/cameras/{cam_id}")
    async def rename_camera(cam_id: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        cam = store.get(cam_id)
        if not cam:
            raise HTTPException(404, "Unbekannte Kamera")
        if "name" in body:
            cam.name = str(body["name"])[:40]
        if "delay_ms" in body:
            # Abgleich mit dem Monitor: −1 … +5 s (der Browser kann eine Quelle höchstens um 4 s zurückhalten)
            try:
                cam.delay_ms = max(-1000, min(5000, round(float(body["delay_ms"]))))
            except (TypeError, ValueError):
                raise HTTPException(400, "delay_ms: Zahl in Millisekunden") from None
            events.add("info", f"Abgleich „{cam.name}“: {cam.delay_ms:+d} ms gegenüber dem Monitor")
        store.save()
        await push_cameras()
        return cam.public()

    @app.delete("/api/cameras/{cam_id}")
    async def delete_camera(cam_id: str) -> dict[str, bool]:
        if (c := store.get(cam_id)):
            events.add("info", f"{'Mikrofon' if c.is_mic else 'Kamera'} „{c.name}“ entfernt")
        store.remove(cam_id)
        if hub.stage.get("focus") == cam_id:
            await hub.set_stage({"focus": None})
        await apply_cameras()
        return {"ok": True}

    @app.get("/api/cameras/{cam_id}/snapshot.jpg")
    async def snapshot(cam_id: str) -> Response:
        if not store.get(cam_id) or not ((hub.status.get("streams") or {}).get(cam_id) or {}).get("ready"):
            raise HTTPException(404, "kein Bild")
        jpg = await snaps.get(cam_id)
        if not jpg:
            raise HTTPException(503, "Standbild nicht verfügbar")
        return Response(jpg, media_type="image/jpeg", headers={"cache-control": "no-store"})

    @app.post("/api/cameras/{cam_id}/relocate")
    async def relocate_camera(cam_id: str) -> dict[str, Any]:
        """Kamera mit neuer IP-Adresse (DHCP) im Netz suchen – anhand der Seriennummer."""
        cam = store.get(cam_id)
        if not cam or cam.kind != "onvif":
            raise HTTPException(400, "Nur für IP-Kameras (ONVIF).")
        taken = {c.ip for c in store.cameras if c.id != cam_id}
        found = await run_in_threadpool(relocate, cam, taken)
        return {"found": found}

    @app.post("/api/cameras/{cam_id}/address")
    async def set_camera_address(cam_id: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        cam = store.get(cam_id)
        ip = str(body.get("ip") or "").strip()
        if not cam or cam.kind != "onvif":
            raise HTTPException(400, "Nur für IP-Kameras (ONVIF).")
        if not own_ip_ok(ip):
            raise HTTPException(400, "Ungültige IP-Adresse")
        old = cam.ip
        cam.ip, cam.onvif_port = ip, int(body.get("port") or cam.onvif_port)
        cam.rtsp_live, cam.rtsp_record = with_host(cam.rtsp_live, ip), with_host(cam.rtsp_record, ip)
        store.save()
        await apply_cameras()
        events.add("ok", f"Kamera „{cam.name}“: neue Adresse {ip} (vorher {old})")
        return cam.public()

    @app.get("/api/profiles")
    async def profiles_list() -> list[dict[str, Any]]:
        return profiles.list()

    @app.post("/api/profiles")
    async def profiles_save(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if not store.cameras:
            raise HTTPException(400, "Noch nichts eingerichtet – erst Kameras oder Mikrofone hinzufügen.")
        try:
            p = profiles.save(str(body.get("name") or ""), store.cameras)
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        active_profile.update(p)
        events.add("info", f"Aufbau als Profil „{p['name']}“ gespeichert")
        return p

    @app.post("/api/profiles/{pid}/load")
    async def profiles_load(pid: str) -> dict[str, Any]:
        if recorder.active:
            raise HTTPException(409, "Während einer Aufnahme nicht möglich – erst stoppen.")
        try:
            name, cams = profiles.load(pid)
        except KeyError:
            raise HTTPException(404, "Unbekanntes Profil") from None
        store.cameras = cams
        store.save()
        await apply_cameras()
        active_profile.update({"id": pid, "name": name})
        events.add("info", f"Profil „{name}“ geladen")
        return {"id": pid, "name": name}

    @app.delete("/api/profiles/{pid}")
    async def profiles_delete(pid: str) -> dict[str, bool]:
        try:
            profiles.delete(pid)
        except KeyError:
            raise HTTPException(404, "Unbekanntes Profil") from None
        if active_profile.get("id") == pid:
            active_profile.update({"id": None, "name": None})
        return {"ok": True}

    @app.post("/api/cameras/order")
    async def order_cameras(ids: list[str] = Body(...)) -> dict[str, bool]:
        store.reorder(ids)
        await apply_cameras()
        return {"ok": True}

    # ───────── Medien-Proxy (MediaMTX hört nur auf 127.0.0.1) ─────────
    async def proxy(request: Request, upstream: str, prefix: str) -> Response:
        body = await request.body()
        headers = {k: v for k, v in request.headers.items()
                   if k.lower() in ("content-type", "if-match", "accept", "range")}
        req = http.build_request(request.method, upstream, content=body, headers=headers, params=request.query_params)
        try:
            r = await http.send(req, stream=True)
        except httpx.HTTPError:
            return JSONResponse({"error": "Medienserver nicht erreichbar"}, status_code=502)
        out = {k: v for k, v in r.headers.items()
               if k.lower() in ("content-type", "location", "link", "etag", "accept-patch", "cache-control",
                                "access-control-expose-headers", "id")}
        if "location" in out and out["location"].startswith("/"):
            out["location"] = prefix + out["location"]
        return StreamingResponse(r.aiter_raw(), status_code=r.status_code, headers=out, background=BackgroundTask(r.aclose))

    @app.api_route("/media/webrtc/{rest:path}", methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"])
    async def webrtc_proxy(rest: str, request: Request) -> Response:
        return await proxy(request, f"http://127.0.0.1:{settings.webrtc_port}/{rest}", "/media/webrtc")

    @app.api_route("/media/hls/{rest:path}", methods=["GET"])
    async def hls_proxy(rest: str, request: Request) -> Response:
        return await proxy(request, f"http://127.0.0.1:{settings.hls_port}/{rest}", "/media/hls")

    # ───────── Seiten ─────────
    if WEB_DIR.exists():
        app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
    else:
        @app.get("/")
        async def no_build() -> HTMLResponse:
            return HTMLResponse(f"<h2>Weboberfläche fehlt</h2><p>Zuerst bauen: <code>npm run build:web</code> "
                                f"(erwartet in {html.escape(str(WEB_DIR))})</p>", status_code=503)

    return AccessGuard(app, settings, sessions, relay.controls, send_cam)  # type: ignore[return-value]
