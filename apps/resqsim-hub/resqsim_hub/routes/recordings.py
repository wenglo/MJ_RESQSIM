"""Aufnahme, Marker, Aufnahmeliste, Szenen, Export und Löschfrist."""
from __future__ import annotations

import contextlib
import json
import math
from dataclasses import asdict
from typing import Any

from fastapi import APIRouter, Body, HTTPException
from fastapi.responses import FileResponse

from ..context import HubContext
from ..media import record_path
from ..recorder import SAFE_FILE


def router(ctx: HubContext) -> APIRouter:
    r = APIRouter()
    hub, recorder, exporter, prefs, rec_error = ctx.hub, ctx.recorder, ctx.exporter, ctx.prefs, ctx.rec_error

    # ───────── Aufnahme & Marker ─────────
    @r.get("/api/recording")
    async def recording_current() -> dict[str, Any]:
        s = recorder.current
        return {"active": recorder.active, "status": recorder.status(), "disk": recorder.disk(),
                "markers": [m.__dict__ for m in s.markers] if s else []}

    @r.post("/api/recording/start")
    async def recording_start(body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        streams = hub.status.get("streams") or {}
        sources = []
        if (streams.get("monitor") or {}).get("ready"):
            sources.append(("monitor", "Monitor", "monitor"))
        for c in ctx.store.cameras:
            if (streams.get(c.id) or {}).get("ready"):
                sources.append((c.id, c.name, record_path(c), c.is_mic))
        try:
            s = await recorder.start(str(body.get("title") or ""), sources)
        except Exception as e:
            raise rec_error(e) from e
        return s.summary()

    @r.post("/api/recording/stop")
    async def recording_stop() -> dict[str, Any]:
        try:
            return (await recorder.stop()).summary()
        except Exception as e:
            raise rec_error(e) from e

    @r.post("/api/recording/marker")
    async def recording_marker(body: dict[str, Any] = Body(default={})) -> dict[str, Any]:
        try:
            # dev_t: Gerätezeit des Instruktors (Zeitpunkt des Tippens, nicht der Ankunft)
            m = await recorder.add_marker(None, str(body.get("label") or ""), str(body.get("level") or "info"),
                                          dev_t=_ms(body.get("dev_t")))
        except Exception as e:
            raise rec_error(e) from e
        return m.__dict__

    @r.get("/api/recordings")
    async def recordings_list() -> dict[str, Any]:
        days = int(prefs.get("retention_days") or 0)
        items = recorder.list()
        for it in items:
            it["expires_ms"] = it["started_ms"] + days * 86400_000 if days > 0 and not it["library"] else None
            with contextlib.suppress(Exception):
                it["size_mb"] = recorder.size_mb(it["id"])
        return {"items": items, "disk": recorder.disk(), "retention_days": days}

    @r.get("/api/settings")
    async def get_settings() -> dict[str, Any]:
        return prefs

    @r.patch("/api/settings")
    async def patch_settings(body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        if "retention_days" in body:
            try:
                d = int(body["retention_days"])
            except (TypeError, ValueError):
                raise HTTPException(400, "Bitte eine Zahl (Tage) angeben.") from None
            if not 0 <= d <= 3650:
                raise HTTPException(400, "0 (nie) bis 3650 Tage.")
            prefs["retention_days"] = d
        ctx.prefs_file.write_text(json.dumps(prefs, indent=2), encoding="utf-8")
        removed = await ctx.cleanup_once()
        return {**prefs, "removed": removed}

    # ───────── Export ─────────
    @r.post("/api/recordings/{sid}/export")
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
        await ctx.push_exports()
        return job.__dict__

    @r.get("/api/recordings/{sid}/exports")
    async def export_list(sid: str) -> dict[str, Any]:
        try:
            return {"files": exporter.list_files(sid), "jobs": exporter.job_list(sid)}
        except Exception as e:
            raise rec_error(e) from e

    @r.get("/api/recordings/{sid}/exports/{name}")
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

    @r.delete("/api/recordings/{sid}/exports/{name}")
    async def export_delete(sid: str, name: str) -> dict[str, bool]:
        if not SAFE_FILE.match(name):
            raise HTTPException(400, "ungültiger Dateiname")
        try:
            d = recorder.dir(sid)
        except Exception as e:
            raise rec_error(e) from e
        (d / "exports" / name).unlink(missing_ok=True)
        return {"ok": True}

    @r.post("/api/exports/{job_id}/cancel")
    async def export_cancel(job_id: str) -> dict[str, bool]:
        await exporter.cancel(job_id)
        return {"ok": True}

    # ───────── Aufnahme bearbeiten ─────────
    @r.get("/api/recordings/{sid}")
    async def recording_get(sid: str) -> dict[str, Any]:
        try:
            s = recorder.load(sid)
        except Exception as e:
            raise rec_error(e) from e
        return {**asdict(s), "summary": s.summary()}

    @r.patch("/api/recordings/{sid}")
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
        await ctx.push_recording()
        return s.summary()

    @r.delete("/api/recordings/{sid}")
    async def recording_delete(sid: str) -> dict[str, bool]:
        try:
            recorder.delete(sid)
        except Exception as e:
            raise rec_error(e) from e
        if (hub.stage.get("replay") or {}).get("rec") == sid:
            await hub.set_stage({"mode": "live"})
        return {"ok": True}

    @r.post("/api/recordings/{sid}/markers")
    async def recording_add_marker(sid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            m = await recorder.add_marker(sid, str(body.get("label") or ""), str(body.get("level") or "info"),
                                          t=_ms(body.get("t")), dev_t=_ms(body.get("dev_t")))
        except Exception as e:
            raise rec_error(e) from e
        return m.__dict__

    @r.delete("/api/recordings/{sid}/markers/{mid}")
    async def recording_delete_marker(sid: str, mid: str) -> dict[str, bool]:
        try:
            await recorder.delete_marker(sid, mid)
        except Exception as e:
            raise rec_error(e) from e
        return {"ok": True}

    @r.post("/api/recordings/{sid}/scenes")
    async def scene_add(sid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            # Bereich in Sekunden ab Aufnahmebeginn – oder in Gerätezeit (dev_start/dev_end, Vorschläge des Instruktors)
            if body.get("dev_start") is not None:
                s = recorder.load(sid)
                a, b = s.dev_to_s(body["dev_start"]), s.dev_to_s(body.get("dev_end"))
            else:
                a, b = body.get("start_s", 0), body.get("end_s", 0)
            return recorder.add_scene(sid, str(body.get("title") or ""), a, b, key=str(body.get("key") or ""),
                                      tone=str(body.get("tone") or "")).__dict__
        except Exception as e:
            raise rec_error(e) from e

    @r.patch("/api/recordings/{sid}/scenes/{scid}")
    async def scene_patch(sid: str, scid: str, body: dict[str, Any] = Body(...)) -> dict[str, Any]:
        try:
            return recorder.update_scene(sid, scid, body).__dict__
        except Exception as e:
            raise rec_error(e) from e

    @r.delete("/api/recordings/{sid}/scenes/{scid}")
    async def scene_delete(sid: str, scid: str) -> dict[str, bool]:
        try:
            recorder.delete_scene(sid, scid)
        except Exception as e:
            raise rec_error(e) from e
        return {"ok": True}

    @r.post("/api/recordings/{sid}/scenes/order")
    async def scene_order(sid: str, ids: list[str] = Body(...)) -> dict[str, bool]:
        try:
            recorder.order_scenes(sid, [str(i) for i in ids])
        except Exception as e:
            raise rec_error(e) from e
        return {"ok": True}

    @r.get("/api/recordings/{sid}/files/{name}")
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

    return r


def _ms(v: Any) -> int | None:
    """Zeitpunkt in ms aus dem Anfragekörper (None: fehlt)"""
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        f = math.nan
    if not math.isfinite(f):
        raise ValueError("Zeitpunkt: Zahl erwartet.")
    return int(f)
