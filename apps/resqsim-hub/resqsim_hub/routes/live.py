"""Live-Verbindungen: Relay /sim, Status /hub, Monitor-Spiegelung über den Tunnel und Medien-Proxy zu MediaMTX."""
from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, Body, HTTPException, Request, WebSocket
from fastapi.responses import JSONResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from ..context import HubContext
from ..media import MONITOR_PATH
from ..observers import ROUND_ID, STATES


def router(ctx: HubContext) -> APIRouter:
    r = APIRouter()

    @r.websocket("/sim")
    async def ws_sim(ws: WebSocket) -> None:
        await ctx.relay.handle(ws)

    @r.websocket("/hub")
    async def ws_hub(ws: WebSocket) -> None:
        await ctx.hub.handle(ws)

    @r.websocket("/observe")
    async def ws_observe(ws: WebSocket) -> None:
        await ctx.observers.handle(ws)

    # ───────── observer roles: the controlling instructor announces the round (observers.py) ─────────
    @r.put("/api/observers/round")
    async def observer_round(body: dict[str, Any] = Body(...)) -> dict[str, bool]:
        rid, state = body.get("id"), body.get("state")
        if not isinstance(rid, str) or not ROUND_ID.fullmatch(rid) or not isinstance(state, str) or state not in STATES:
            raise HTTPException(400, "Runde: Kennung oder Stand ungültig.")
        await ctx.observers.set_round(rid, state, body.get("arrest") is True)
        return {"ok": True}

    @r.delete("/api/observers/round/{rid}")
    async def observer_round_close(rid: str) -> dict[str, bool]:
        return {"ok": await ctx.observers.close_round(rid)}

    @r.websocket("/media/ingest/{path}")
    async def ws_ingest(ws: WebSocket, path: str) -> None:
        """Monitor-Spiegelung über den Tunnel (WebRTC kommt von außen nicht durch) – siehe ingest.py."""
        cam = ctx.store.get(path)
        if path == MONITOR_PATH:
            await ctx.ingest.handle(ws, path)
        elif cam and cam.kind == "browser":
            # Kamera eines anderen Geräts über den Tunnel: flüssiger und schärfer als die Monitor-Spiegelung
            await ctx.ingest.handle(ws, path, fps=25, kbps=2500)
        else:
            await ws.close(code=4404)

    # ───────── Medien-Proxy (MediaMTX hört nur auf 127.0.0.1) ─────────
    async def proxy(request: Request, upstream: str, prefix: str) -> Response:
        body = await request.body()
        headers = {k: v for k, v in request.headers.items()
                   if k.lower() in ("content-type", "if-match", "accept", "range")}
        req = ctx.http.build_request(request.method, upstream, content=body, headers=headers, params=request.query_params)
        try:
            resp = await ctx.http.send(req, stream=True)
        except httpx.HTTPError:
            return JSONResponse({"error": "Medienserver nicht erreichbar"}, status_code=502)
        out = {k: v for k, v in resp.headers.items()
               if k.lower() in ("content-type", "location", "link", "etag", "accept-patch", "cache-control",
                                "access-control-expose-headers", "id")}
        if "location" in out and out["location"].startswith("/"):
            out["location"] = prefix + out["location"]
        return StreamingResponse(resp.aiter_raw(), status_code=resp.status_code, headers=out, background=BackgroundTask(resp.aclose))

    @r.api_route("/media/webrtc/{rest:path}", methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"])
    async def webrtc_proxy(rest: str, request: Request) -> Response:
        return await proxy(request, f"http://127.0.0.1:{ctx.settings.webrtc_port}/{rest}", "/media/webrtc")

    @r.api_route("/media/hls/{rest:path}", methods=["GET"])
    async def hls_proxy(rest: str, request: Request) -> Response:
        return await proxy(request, f"http://127.0.0.1:{ctx.settings.hls_port}/{rest}", "/media/hls")

    return r
