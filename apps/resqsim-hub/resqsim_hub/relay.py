"""WebSocket-Relays.

/sim  – gleiche Logik wie bisher in vite.config.ts: Befehle Instruktor → Gerät, Zustand Gerät → Instruktoren.
        Neu: Rolle 'viewer' (Publikum/Debriefing) bekommt den Zustand, darf aber keine Befehle senden.
/hub  – Bühnenzustand der Publikumsansicht (Layout, Fokus, Einblendung), Kamera- und Tunnelstatus.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Any, Awaitable, Callable

from fastapi import WebSocket, WebSocketDisconnect


def client_meta(ws: WebSocket, role: str) -> dict[str, Any]:
    """Wer ist verbunden? Rolle, Gerätetyp (aus dem User-Agent), lokal oder über den Tunnel, seit wann."""
    ua = ws.headers.get("user-agent", "")
    device = ("iPad" if "iPad" in ua or ("Macintosh" in ua and "Mobile" in ua) else "iPhone" if "iPhone" in ua
              else "Android" if "Android" in ua else "Windows" if "Windows" in ua else "Mac" if "Macintosh" in ua
              else "Linux" if "Linux" in ua else "unbekannt")
    remote = "cf-connecting-ip" in ws.headers
    ip = ws.headers.get("cf-connecting-ip") if remote else (ws.client.host if ws.client else "")
    return {"role": role, "device": device, "remote": remote, "ip": ip or "", "since": int(time.time() * 1000)}


OnChange = Callable[[], Awaitable[None]] | None


class SimRelay:
    def __init__(self, on_snapshot: Callable[[Any], None] | None = None) -> None:
        self.roles: dict[WebSocket, str] = {}
        self.meta: dict[WebSocket, dict[str, Any]] = {}
        self.last_snapshot: Any = None
        self.on_snapshot = on_snapshot
        #: wird aufgerufen, wenn sich jemand an- oder abmeldet (Zentrale)
        self.on_change: OnChange = None

    async def _changed(self) -> None:
        if self.on_change:
            await self.on_change()

    def clients(self) -> list[dict[str, Any]]:
        return list(self.meta.values())

    async def _send(self, role: str | tuple[str, ...], msg: Any) -> None:
        data = json.dumps(msg)
        roles = (role,) if isinstance(role, str) else role
        for ws, r in list(self.roles.items()):
            if r in roles:
                try:
                    await ws.send_text(data)
                except Exception:
                    self.roles.pop(ws, None)

    async def _peers(self) -> None:
        n = sum(1 for r in self.roles.values() if r == "instructor")
        await self._send("device", {"peers": n})

    async def handle(self, ws: WebSocket) -> None:
        await ws.accept()
        try:
            while True:
                raw = await ws.receive_text()
                try:
                    m = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(m, dict):
                    continue
                if m.get("hello"):
                    self.roles[ws] = str(m["hello"])
                    self.meta[ws] = client_meta(ws, self.roles[ws])
                    await self._peers()
                    await self._changed()
                    if self.roles[ws] == "viewer" and self.last_snapshot is not None:
                        await ws.send_text(json.dumps({"snapshot": self.last_snapshot}))
                    continue
                role = self.roles.get(ws)
                if m.get("cmd") is not None and role == "instructor":
                    await self._send("device", {"cmd": m["cmd"]})
                if m.get("snapshot") is not None and role == "device":
                    self.last_snapshot = m["snapshot"]
                    if self.on_snapshot and isinstance(m["snapshot"], dict):
                        self.on_snapshot(m["snapshot"])
                    await self._send(("instructor", "viewer"), {"snapshot": m["snapshot"]})
        except WebSocketDisconnect:
            pass
        finally:
            self.roles.pop(ws, None)
            had = self.meta.pop(ws, None)
            await self._peers()
            if had:
                await self._changed()


class HubChannel:
    """Status für Publikum und Debriefer. Der Bühnenzustand wird nur vom Debriefer gesetzt."""

    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()
        #: angemeldete Seiten (debrief, audience, review, center) – Hallo-Nachricht nach dem Verbinden
        self.meta: dict[WebSocket, dict[str, Any]] = {}
        self.on_change: OnChange = None
        # mode: live | replay. replay: {rec, scene, title, g0, wall, playing, rate, start, end, focus, audio}
        self.stage: dict[str, Any] = {"layout": "grid", "focus": None, "banner": "", "audio": "monitor",
                                      "mode": "live", "replay": None}
        self.status: dict[str, Any] = {}
        self._lock = asyncio.Lock()

    def snapshot(self) -> dict[str, Any]:
        # server_ms: Uhrabgleich für die synchrone Wiedergabe beim Publikum
        return {"stage": self.stage, "server_ms": int(time.time() * 1000), **self.status}

    async def broadcast(self) -> None:
        data = json.dumps(self.snapshot())
        for ws in list(self.clients):
            try:
                await ws.send_text(data)
            except Exception:
                self.clients.discard(ws)
                self.meta.pop(ws, None)

    def page_clients(self) -> list[dict[str, Any]]:
        return list(self.meta.values())

    async def set_status(self, **kw: Any) -> None:
        self.status.update(kw)
        await self.broadcast()

    async def set_stage(self, patch: dict[str, Any]) -> dict[str, Any]:
        async with self._lock:
            for k in ("layout", "focus", "banner", "audio", "mode", "replay"):
                if k in patch:
                    self.stage[k] = patch[k]
            if self.stage.get("mode") != "replay":
                self.stage["mode"], self.stage["replay"] = "live", None
            elif isinstance(self.stage.get("replay"), dict):
                # „wall“ setzt der Server: Zeitpunkt, zu dem die Position g0 galt
                self.stage["replay"]["wall"] = int(time.time() * 1000)
        await self.broadcast()
        return self.stage

    async def handle(self, ws: WebSocket) -> None:
        await ws.accept()
        self.clients.add(ws)
        try:
            await ws.send_text(json.dumps(self.snapshot()))
            while True:
                raw = await ws.receive_text()  # Keepalive („ping“) oder Anmeldung; Änderungen laufen über die REST-API
                if raw.startswith("{"):
                    try:
                        m = json.loads(raw)
                    except ValueError:
                        continue
                    if isinstance(m, dict) and isinstance(m.get("hello"), str):
                        self.meta[ws] = client_meta(ws, m["hello"][:20])
                        if self.on_change:
                            await self.on_change()
        except WebSocketDisconnect:
            pass
        finally:
            self.clients.discard(ws)
            if self.meta.pop(ws, None) and self.on_change:
                await self.on_change()
