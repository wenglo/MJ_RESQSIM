"""Info, Zugang (PIN, Sitzung, Schlüssel), Bühne, QR-Codes und die Systemfunktionen der Zentrale."""
from __future__ import annotations

import os
import secrets
import shutil
import time
from typing import Any

import segno
from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response

from .. import cameras as camlib
from ..access import ADMIN, AUTH_COOKIE, LEVEL_NAME, VIEWER, RateLimited
from ..context import HubContext
from ..setup_tools import diagnostics_zip, network_check
from ..tunnel import share_links


def router(ctx: HubContext) -> APIRouter:
    r = APIRouter()
    settings, hub, relay, sessions, events = ctx.settings, ctx.hub, ctx.relay, ctx.sessions, ctx.events

    # ───────── Info / Bühne ─────────
    @r.get("/api/info")
    async def info(request: Request) -> dict[str, Any]:
        level = request.scope.get("resqsim_level", VIEWER)
        return {
            "remote": "cf-connecting-ip" in request.headers,
            "lan": ctx.lan_urls(),
            "accessKey": settings.access_key if level >= ADMIN and "cf-connecting-ip" not in request.headers else None,
            "level": LEVEL_NAME[level],
            "laptop": bool(request.scope.get("resqsim_laptop")),  # Seite läuft am Laptop selbst (USB-Kameras nur dort)
            **hub.snapshot(level),
        }

    # ───────── Zugang: PIN, Sitzung (access.py) ─────────
    @r.post("/api/login")
    async def login(request: Request, body: dict[str, Any] = Body(...)) -> Response:
        who = request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "")
        try:
            token = sessions.check_pin(who, str(body.get("pin") or ""))
        except RateLimited as e:
            raise HTTPException(429, str(e)) from None
        if not token:
            raise HTTPException(401, "PIN falsch – sie steht in der Zentrale unter „Geräte verbinden“.")
        secure = "; Secure" if "cf-connecting-ip" in request.headers else ""
        resp = JSONResponse({"ok": True})
        resp.headers.append("set-cookie", f"{AUTH_COOKIE}={token}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax{secure}")
        events.add("info", f"Instruktor per PIN angemeldet · {who}")
        return resp

    @r.post("/api/logout")
    async def logout() -> Response:
        resp = JSONResponse({"ok": True})
        resp.headers.append("set-cookie", f"{AUTH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")
        return resp

    @r.post("/api/access/renew")
    async def access_renew() -> dict[str, Any]:
        """„Neue Sitzung“: neue PIN und Schlüssel – alle Geräte außer dem Laptop müssen sich neu anmelden."""
        sessions.renew()
        n = await relay.kick() + await hub.kick() + await ctx.observers.kick()
        # Sende-Links der Kameras anderer Geräte gelten ebenfalls nicht mehr
        for c in ctx.store.cameras:
            if c.kind == "browser":
                c.send_token = secrets.token_urlsafe(18)
        ctx.store.save()
        await ctx.update_tunnel_links()
        events.add("warn", "Neue Sitzung – alle Geräte abgemeldet, neue PIN")
        return {**sessions.public(), "kicked": n}

    @r.post("/api/control/release")
    async def control_release() -> dict[str, Any]:
        """Zentrale: Steuerung entziehen – das Gerät sieht nur noch zu; übernehmen geht dann wieder (frei, ohne PIN)."""
        if not await relay.release():
            raise HTTPException(409, "Kein Instruktor-Gerät steuert gerade.")
        events.add("warn", "Instruktor-Steuerung von der Zentrale entzogen")
        return {"ok": True}

    @r.post("/api/stage")
    async def set_stage(patch: dict[str, Any] = Body(...)) -> dict[str, Any]:
        return await hub.set_stage(patch)

    @r.get("/api/qr/{which}.svg")
    async def qr(which: str, base: str | None = None) -> Response:
        """QR-Code für einen der Zugangslinks: öffentlich (Tunnel) oder – mit ?base= – für eine eigene LAN-Adresse."""
        if base:
            if base not in ctx.lan_urls():
                raise HTTPException(400, "unbekannte Adresse")
            links = share_links(base, None, sessions.public()["tokens"])
        else:
            links = (hub.status.get("tunnel") or {}).get("links") or {}
        if which not in links:
            raise HTTPException(404, "Kein Tunnel aktiv")
        svg = segno.make(links[which], error="m").svg_inline(scale=6, dark="#000", light="#fff", border=4, omitsize=True)
        return Response(svg, media_type="image/svg+xml")

    # ───────── Zentrale: Gesamtstatus und Diagnose ─────────
    @r.get("/api/system")
    async def system(request: Request) -> dict[str, Any]:
        return ctx.system_info("cf-connecting-ip" in request.headers)

    @r.get("/api/system/netcheck")
    async def netcheck() -> dict[str, Any]:
        t = hub.status.get("tunnel") or {}
        res = await network_check(camlib.local_ipv4(), ctx.store.cameras, ctx.reach.summary(),
                                  [*relay.clients(), *hub.page_clients()], ctx.tunnel.active, t.get("url"))
        ctx.netmon.refresh()
        return res

    @r.get("/api/system/diagnostics.zip")
    async def diagnostics() -> Response:
        info = ctx.system_info(True, with_access=False)  # ohne Zugangsschlüssel, PIN und Sitzungs-Schlüssel
        data = await run_in_threadpool(diagnostics_zip, ctx.data_dir, info, events.list(200), [c.public() for c in ctx.store.cameras])
        name = time.strftime("resqsim-diagnose-%Y%m%d-%H%M.zip")
        return Response(data, media_type="application/zip", headers={"content-disposition": f'attachment; filename="{name}"'})

    @r.post("/api/system/access-key/renew")
    async def renew_key(request: Request) -> dict[str, Any]:
        if "cf-connecting-ip" in request.headers:
            raise HTTPException(403, "Nur am Laptop bzw. im lokalen Netz möglich.")
        if os.environ.get("RESQSIM_ACCESS_KEY"):
            raise HTTPException(409, "Der Schlüssel ist in der .env-Datei festgelegt (RESQSIM_ACCESS_KEY) – dort ändern.")
        settings.access_key = secrets.token_urlsafe(9)
        (ctx.data_dir / "access_key.txt").write_text(settings.access_key, encoding="utf-8")
        await ctx.update_tunnel_links()
        events.add("warn", "Zugangsschlüssel erneuert – alte Links gelten nicht mehr")
        return {"accessKey": settings.access_key}

    @r.post("/api/identify")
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

    @r.post("/api/sync/flash")
    async def sync_flash(body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        """Abgleich: der Monitor blinkt einige Sekunden schwarz/weiß in unregelmäßigem Takt – auf dem Display (die Kamera
        filmt es) und im Spiegelbild. Die Zentrale vergleicht beide Bilder und misst so, wie viel später die Kamera ist."""
        try:
            secs = max(4, min(20, int(body.get("s") or 10)))
        except (TypeError, ValueError):
            secs = 10
        n = await relay.send_devices({"flash": {"s": secs, "seed": secrets.randbelow(1 << 30)}})
        if not n:
            raise HTTPException(409, "Kein Monitor verbunden.")
        return {"sent": n, "s": secs}

    @r.post("/api/system/media/restart")
    async def media_restart() -> dict[str, bool]:
        if not ctx.media.available:
            raise HTTPException(409, "MediaMTX ist nicht installiert.")
        if ctx.recorder.active:
            raise HTTPException(409, "Während einer Aufnahme nicht möglich – erst stoppen.")
        ctx.media.restart()
        return {"ok": True}

    @r.post("/api/system/tunnel/start")
    async def tunnel_start() -> dict[str, bool]:
        if not settings.cloudflared and not shutil.which("npx"):
            raise HTTPException(409, "cloudflared ist nicht installiert (winget install Cloudflare.cloudflared).")
        if await ctx.tunnel.start():
            await hub.set_status(tunnel={"url": None, "links": None, "enabled": True, "error": None})
        return {"ok": True}

    @r.post("/api/system/tunnel/stop")
    async def tunnel_stop() -> dict[str, bool]:
        ctx.tunnel.stop()
        await hub.set_status(tunnel={"url": None, "links": None, "enabled": False, "error": None})
        return {"ok": True}

    @r.post("/api/system/tunnel/restart")
    async def tunnel_restart() -> dict[str, bool]:
        if not ctx.tunnel.restart():
            raise HTTPException(409, "Tunnel läuft gerade nicht.")
        return {"ok": True}

    return r
