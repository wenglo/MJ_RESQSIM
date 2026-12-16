"""FastAPI-App: setzt Kontext (context.py), Routen (routes/), Seiten und den Zugangs-Wächter (guard.py) zusammen."""
from __future__ import annotations

import contextlib
import html

from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from .context import HubContext
from .guard import AccessGuard
from .routes import cameras, live, recordings, system
from .settings import DATA_DIR, WEB_DIR, Settings


def create_app(settings: Settings) -> FastAPI:
    # DATA_DIR wird erst hier gelesen: Tests setzen app.DATA_DIR auf einen eigenen Ordner
    ctx = HubContext(settings, DATA_DIR)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        await ctx.startup()
        yield
        await ctx.shutdown()

    app = FastAPI(title="MJ_RESQSIM Hub", lifespan=lifespan, docs_url=None, redoc_url=None)
    for mod in (live, system, recordings, cameras):
        app.include_router(mod.router(ctx))

    # ───────── Seiten ─────────
    if WEB_DIR.exists():
        app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
    else:
        @app.get("/")
        async def no_build() -> HTMLResponse:
            return HTMLResponse(f"<h2>Weboberfläche fehlt</h2><p>Zuerst bauen: <code>npm run build:web</code> "
                                f"(erwartet in {html.escape(str(WEB_DIR))})</p>", status_code=503)

    return AccessGuard(app, settings, ctx.sessions, ctx.relay.controls, ctx.send_cam)  # type: ignore[return-value]
