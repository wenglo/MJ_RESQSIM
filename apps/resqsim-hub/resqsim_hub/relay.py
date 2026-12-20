"""WebSocket-Relays.

/sim  – gleiche Logik wie packages/web-shared/src/relay.ts: Befehle Instruktor → Gerät, Zustand, Spiegelbild und Ausdrucke
        Gerät → Instruktoren, Lebenszeichen alle 4 s.
        Neu: Rolle 'viewer' (Publikum) bekommt den Zustand, darf aber keine Befehle senden.
        Steuerung: es steuert immer nur EIN Instruktor-Gerät (das erste); weitere sehen nur zu. Übernehmen nur mit der
        PIN aus der Zentrale (der Laptop selbst ohne PIN), die Zentrale kann die Steuerung entziehen.
/hub  – Bühnenzustand der Publikumsansicht (Layout, Fokus, Einblendung), Kamera- und Tunnelstatus.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import re
import secrets
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

from .access import ADMIN, INSTRUCTOR, MONITOR, VIEWER, RateLimited


def ws_level(ws: WebSocket) -> int:
    """Zugangsstufe der Verbindung (setzt AccessGuard in guard.py); ohne Angabe nur Zuschauen."""
    return int(ws.scope.get("resqsim_level", VIEWER))


def ws_by_token(ws: WebSocket) -> bool:
    """Angemeldet über einen Sitzungs-Schlüssel (nicht der Laptop selbst) – „Neue Sitzung“ trennt diese Verbindungen."""
    return not ws.scope.get("resqsim_laptop") and ws_level(ws) >= MONITOR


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


#: Rollen am /sim-Relay und die nötige Zugangsstufe; 'viewer' (Publikum) liest nur mit
SIM_ROLES = {"device": MONITOR, "instructor": INSTRUCTOR, "viewer": VIEWER}
#: Lebenszeichen-Takt (s) wie relay.ts (HEARTBEAT_MS): die Seiten trennen nach 12 s ohne Nachricht (LINK_TIMEOUT_MS)
HEARTBEAT_S = 4.0
#: so viele Ausdrucke der Sitzung bekommen später verbundene Instruktor-Geräte nachgeliefert
MAX_PRINTOUTS = 30
#: bricht die Verbindung des steuernden Geräts ab (Neuladen, WLAN kurz weg, iPad schläft), bleibt die Steuerung so
#: lange für dieses Gerät reserviert – erst danach ist sie frei
CONTROL_GRACE_S = 30.0
#: Geräte-Kennung der Instruktor-Seite (zufällig, im Browser gespeichert; wird nie an andere Geräte weitergegeben)
CLIENT_ID = re.compile(r"[A-Za-z0-9_-]{8,64}")
#: Befehle, die auch zuschauende Instruktor-Geräte senden dürfen (ändern nichts am Gerät)
READ_ONLY_CMDS = {"mirror"}


class SimRelay:
    """Gleiche Logik wie packages/web-shared/src/relay.ts (Vite-Dev-Server), dazu die Rolle 'viewer' und die Anmeldeliste."""

    def __init__(self, on_snapshot: Callable[[Any], None] | None = None, heartbeat_s: float = HEARTBEAT_S,
                 check_pin: Callable[[str, str], bool] | None = None, control_grace_s: float | None = None) -> None:
        self.roles: dict[WebSocket, str] = {}
        self.meta: dict[WebSocket, dict[str, Any]] = {}
        #: Geräte-Kennung je Instruktor-Verbindung
        self.ids: dict[WebSocket, str] = {}
        #: Steuerung: Kennung des steuernden Geräts und wer es ist (Gerätetyp, Adresse, seit wann es steuert)
        self.ctl_id: str | None = None
        self.ctl_meta: dict[str, Any] | None = None
        self._ctl_release: asyncio.Task | None = None
        #: PIN prüfen (access.Sessions.check_pin): (wer, pin) → richtig? Wirft RateLimited
        self.check_pin = check_pin
        self.control_grace_s = CONTROL_GRACE_S if control_grace_s is None else control_grace_s
        #: wird aufgerufen, wenn die Steuerung wechselt (Zentrale)
        self.on_control: OnChange = None
        self.last_snapshot: Any = None
        self.printouts: list[Any] = []
        self.on_snapshot = on_snapshot
        self.heartbeat_s = heartbeat_s
        #: wird aufgerufen, wenn sich jemand an- oder abmeldet (Zentrale)
        self.on_change: OnChange = None

    async def _changed(self) -> None:
        if self.on_change:
            await self.on_change()

    def clients(self) -> list[dict[str, Any]]:
        return list(self.meta.values())

    # ───────── Steuerung: genau ein Instruktor-Gerät ─────────
    def controls(self, client_id: str | None) -> bool:
        """Steuert dieses Gerät gerade? (auch für die REST-Schnittstellen der Stufe Instruktor)"""
        return bool(client_id) and client_id == self.ctl_id

    def control_info(self) -> dict[str, Any] | None:
        """Wer steuert (für Zentrale und zuschauende Geräte): Gerätetyp, Adresse, öffentlich?, seit wann, verbunden?"""
        if not self.ctl_id or not self.ctl_meta:
            return None
        online = any(i == self.ctl_id for i in self.ids.values())
        return {**self.ctl_meta, "online": online}

    async def _push_control(self, taken_from: str | None = None) -> None:
        """Jedem Instruktor-Gerät seinen Stand schicken: steuere ich? wer sonst?"""
        info = self.control_info()
        for ws, cid in list(self.ids.items()):
            msg: dict[str, Any] = {"mine": cid == self.ctl_id, "by": info}
            if taken_from and cid == taken_from:
                msg["taken"] = True
            with contextlib.suppress(Exception):
                await ws.send_text(json.dumps({"control": msg}))
        for ws, cid in self.ids.items():  # Kennzeichen „steuert“ in der Anmeldeliste der Zentrale
            if ws in self.meta:
                self.meta[ws]["ctl"] = cid == self.ctl_id
        if self.on_control:
            await self.on_control()

    def _take(self, ws: WebSocket, cid: str) -> None:
        if self._ctl_release:
            self._ctl_release.cancel()
            self._ctl_release = None
        m = client_meta(ws, "instructor")
        self.ctl_id = cid
        self.ctl_meta = {"device": m["device"], "ip": m["ip"], "remote": m["remote"], "since": m["since"]}

    async def release(self) -> bool:
        """Steuerung freigeben (Zentrale oder das steuernde Gerät selbst); False, wenn niemand steuerte."""
        if not self.ctl_id:
            return False
        if self._ctl_release:
            self._ctl_release.cancel()
            self._ctl_release = None
        old = self.ctl_id
        self.ctl_id = self.ctl_meta = None
        await self._push_control(taken_from=old)
        return True

    async def _release_later(self, cid: str) -> None:
        """Verbindung des steuernden Geräts weg: nach der Schonfrist freigeben, wenn es nicht zurückkam."""
        await asyncio.sleep(self.control_grace_s)
        self._ctl_release = None
        if self.ctl_id == cid and not any(i == cid for i in self.ids.values()):
            self.ctl_id = self.ctl_meta = None
            await self._push_control()

    async def _takeover(self, ws: WebSocket, body: Any) -> dict[str, Any]:
        """Steuerung übernehmen: frei → sofort; sonst nur mit der PIN aus der Zentrale (der Laptop selbst ohne)."""
        cid = self.ids.get(ws)
        if not cid:
            return {"ok": False, "error": "Nur für Instruktor-Geräte."}
        if cid == self.ctl_id:
            return {"ok": True}
        if self.ctl_id and ws_level(ws) < ADMIN:
            pin = str(body.get("pin") or "") if isinstance(body, dict) else ""
            if not self.check_pin:
                return {"ok": False, "error": "PIN-Prüfung nicht verfügbar."}
            who = ws.headers.get("cf-connecting-ip") or (ws.client.host if ws.client else "")
            try:
                ok = self.check_pin(who, pin)
            except RateLimited as e:
                return {"ok": False, "error": str(e)}
            if not ok:
                return {"ok": False, "error": "PIN falsch – sie steht in der Zentrale unter „Geräte verbinden“."}
        old = self.ctl_id
        self._take(ws, cid)
        await self._push_control(taken_from=old)
        return {"ok": True}

    def busy(self) -> bool:
        """Sind Monitor oder Instruktor verbunden? (Dann läuft die Sitzung nicht ab.)"""
        return any(r in ("device", "instructor") for r in self.roles.values())

    async def kick(self) -> int:
        """„Neue Sitzung“: alle über einen Sitzungs-Schlüssel angemeldeten Verbindungen trennen."""
        n = 0
        for ws in list(self.roles):
            if ws_by_token(ws):
                n += 1
                with contextlib.suppress(Exception):
                    await ws.close(code=4401)
        return n

    async def _send(self, role: str | tuple[str, ...], msg: Any) -> None:
        data = json.dumps(msg)
        roles = (role,) if isinstance(role, str) else role
        for ws, r in list(self.roles.items()):
            if r in roles:
                try:
                    await ws.send_text(data)
                except Exception:
                    self.roles.pop(ws, None)

    async def send_devices(self, msg: Any) -> int:
        """Nachricht an alle Monitor-Seiten (z. B. „identify“); Rückgabe: an wie viele."""
        n = sum(1 for r in self.roles.values() if r == "device")
        await self._send("device", msg)
        return n

    async def _peers(self) -> None:
        n = sum(1 for r in self.roles.values() if r == "instructor")
        await self._send("device", {"peers": n})

    async def _heartbeat(self, ws: WebSocket) -> None:
        """Lebenszeichen { hb }: die Seite erkennt daran eine halboffene Verbindung und verbindet neu (control.ts)."""
        data = json.dumps({"hb": 1})
        while True:
            await asyncio.sleep(self.heartbeat_s)
            try:
                await ws.send_text(data)
            except Exception:
                return

    async def handle(self, ws: WebSocket) -> None:
        await ws.accept()
        beat = asyncio.create_task(self._heartbeat(ws))
        try:
            while True:
                raw = await ws.receive_text()
                try:
                    m = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(m, dict):
                    continue
                if "hello" in m:
                    # Rolle einmal je Verbindung: ein Instruktor kann sich nicht nachträglich als Gerät ausgeben
                    hello = m["hello"]
                    if not isinstance(hello, str) or hello not in SIM_ROLES or ws in self.roles:
                        continue
                    if ws_level(ws) < SIM_ROLES[hello]:
                        # nicht angemeldet: die Seite lädt neu und zeigt die Anmeldung
                        await ws.send_text(json.dumps({"denied": hello}))
                        await ws.close(code=4403)
                        return
                    self.roles[ws] = hello
                    self.meta[ws] = client_meta(ws, hello)
                    if hello == "instructor":
                        cid = m.get("id")
                        self.ids[ws] = cid if isinstance(cid, str) and CLIENT_ID.fullmatch(cid) else secrets.token_urlsafe(12)
                        if self.ctl_id is None:  # niemand steuert: das erste Instruktor-Gerät übernimmt
                            self._take(ws, self.ids[ws])
                        elif self.ctl_id == self.ids[ws] and self._ctl_release:  # das steuernde Gerät ist zurück
                            self._ctl_release.cancel()
                            self._ctl_release = None
                        await self._push_control()
                    await self._peers()
                    await self._changed()
                    if hello == "instructor" and self.printouts:
                        await ws.send_text(json.dumps({"printouts": self.printouts}))
                    # letzter Gerätezustand sofort, nicht erst mit der nächsten Meldung
                    if hello in ("instructor", "viewer") and self.last_snapshot is not None:
                        await ws.send_text(json.dumps({"snapshot": self.last_snapshot}))
                    continue
                role = self.roles.get(ws)
                if role == "instructor" and "takeover" in m:
                    await ws.send_text(json.dumps({"takeover": await self._takeover(ws, m["takeover"])}))
                    continue
                if role == "instructor" and "release" in m:
                    if self.controls(self.ids.get(ws)):
                        await self.release()
                    continue
                # to: Zielgerät (mehrere Geräteseiten offen) – jedes Gerät nimmt nur eigene Befehle an
                if m.get("cmd") is not None and role == "instructor":
                    cmd = m["cmd"]
                    if not self.controls(self.ids.get(ws)) and not (isinstance(cmd, dict) and cmd.get("t") in READ_ONLY_CMDS):
                        # zuschauendes Gerät: nichts weitergeben, Stand neu schicken (die Seite zeigt „Nur ansehen“)
                        info = self.control_info()
                        await ws.send_text(json.dumps({"control": {"mine": False, "by": info, "rejected": True}}))
                        continue
                    to = {"to": m["to"]} if isinstance(m.get("to"), str) else {}
                    await self._send("device", {"cmd": cmd, **to})
                if role != "device":
                    continue
                dev = {"dev": m["dev"]} if isinstance(m.get("dev"), str) else {}
                if m.get("snapshot") is not None:
                    self.last_snapshot = m["snapshot"]
                    if self.on_snapshot and isinstance(m["snapshot"], dict):
                        try:  # Aufnahme-Marker; ein Fehler dort (z. B. Platte voll) darf das Gerät nicht trennen
                            self.on_snapshot(m["snapshot"])
                        except Exception as e:
                            print(f"[relay] Snapshot nicht übernommen: {e}")
                    await self._send(("instructor", "viewer"), {"snapshot": m["snapshot"]})
                # Spiegelbild des Monitors für die Monitoransicht des Instruktors (nur auf Anforderung)
                if isinstance(m.get("screen"), str):
                    await self._send("instructor", {"screen": m["screen"], **dev})
                if m.get("printout") is not None:
                    self.printouts = [m["printout"], *self.printouts][:MAX_PRINTOUTS]
                    await self._send("instructor", {"printout": m["printout"], **dev})
        except WebSocketDisconnect:
            pass
        finally:
            beat.cancel()
            if self.roles.get(ws) == "device":
                self.last_snapshot = None
            self.roles.pop(ws, None)
            cid = self.ids.pop(ws, None)
            had = self.meta.pop(ws, None)
            if cid and cid == self.ctl_id and not any(i == cid for i in self.ids.values()):
                # steuerndes Gerät weg: Steuerung noch kurz reservieren (Neuladen, WLAN kurz weg)
                if self._ctl_release:
                    self._ctl_release.cancel()
                self._ctl_release = asyncio.create_task(self._release_later(cid))
                await self._push_control()
            await self._peers()
            if had:
                await self._changed()


class HubChannel:
    """Status für Publikum und Zentrale. Der Bühnenzustand wird über die REST-API gesetzt (künftig aus dem Instruktor).

    stage_file: die Ton-Auswahl fürs Publikum („Ton am Beamer“) übersteht einen Neustart – sonst war ein eingeschaltetes
    Funkmikrofon nach einem Neustart des Hubs beim Publikum wieder stumm. Großbild, Einblendung und Wiedergabe gehören
    zum Augenblick und beginnen neu.
    """

    def __init__(self, stage_file: Path | None = None) -> None:
        self.clients: set[WebSocket] = set()
        #: Zentrale (ADMIN) bekommt zusätzlich die Tunnel-Links mit Schlüsseln; alle anderen nicht
        #: angemeldete Seiten (audience, center) – Hallo-Nachricht nach dem Verbinden
        self.meta: dict[WebSocket, dict[str, Any]] = {}
        self.on_change: OnChange = None
        # mode: live | replay. replay: {rec, scene, title, g0, wall, playing, rate, start, end, focus, audio}
        self.stage: dict[str, Any] = {"layout": "grid", "focus": None, "banner": "", "audio": "monitor",
                                      "mode": "live", "replay": None}
        self.stage_file = stage_file
        if stage_file:
            with contextlib.suppress(Exception):
                saved = json.loads(stage_file.read_text(encoding="utf-8"))
                if saved.get("audio") is None or isinstance(saved.get("audio"), str):
                    self.stage["audio"] = saved.get("audio")
        self.status: dict[str, Any] = {}
        self._lock = asyncio.Lock()

    def snapshot(self, level: int = ADMIN) -> dict[str, Any]:
        # server_ms: Uhrabgleich für die synchrone Wiedergabe beim Publikum
        snap = {"stage": self.stage, "server_ms": int(time.time() * 1000), **self.status}
        if level < ADMIN and isinstance(snap.get("tunnel"), dict):
            # Links enthalten Zugangs- und Sitzungs-Schlüssel: nur für die Zentrale
            snap["tunnel"] = {**snap["tunnel"], "links": None}
        if level < ADMIN and isinstance(snap.get("control"), dict):
            snap["control"] = {**snap["control"], "ip": ""}  # Adresse des steuernden Geräts nur für die Zentrale
        return snap

    async def broadcast(self) -> None:
        data = {lvl: json.dumps(self.snapshot(lvl)) for lvl in (VIEWER, ADMIN)}
        for ws in list(self.clients):
            try:
                await ws.send_text(data[ADMIN if ws_level(ws) >= ADMIN else VIEWER])
            except Exception:
                self.clients.discard(ws)
                self.meta.pop(ws, None)

    async def kick(self) -> int:
        """„Neue Sitzung“: über einen Sitzungs-Schlüssel verbundene Seiten trennen (sie melden sich neu an)."""
        n = 0
        for ws in list(self.clients):
            if ws_by_token(ws):
                n += 1
                with contextlib.suppress(Exception):
                    await ws.close(code=4401)
        return n

    def page_clients(self) -> list[dict[str, Any]]:
        return list(self.meta.values())

    async def send_pages(self, role: str, msg: Any) -> int:
        """Nachricht nur an angemeldete Seiten einer Rolle (z. B. Publikum); Rückgabe: an wie viele."""
        data = json.dumps(msg)
        n = 0
        for ws, m in list(self.meta.items()):
            if m.get("role") == role:
                try:
                    await ws.send_text(data)
                    n += 1
                except Exception:
                    pass
        return n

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
            if "audio" in patch and self.stage_file:
                with contextlib.suppress(OSError):
                    self.stage_file.write_text(json.dumps({"audio": self.stage["audio"]}), encoding="utf-8")
        await self.broadcast()
        return self.stage

    async def handle(self, ws: WebSocket) -> None:
        await ws.accept()
        self.clients.add(ws)
        try:
            await ws.send_text(json.dumps(self.snapshot(ws_level(ws))))
            while True:
                raw = await ws.receive_text()  # Keepalive („ping“) oder Anmeldung; Änderungen laufen über die REST-API
                if raw.startswith("{"):
                    try:
                        m = json.loads(raw)
                    except ValueError:
                        continue
                    if isinstance(m, dict) and isinstance(m.get("hello"), str):
                        role = m["hello"][:20]
                        if role == "center" and ws_level(ws) < ADMIN:
                            continue  # nur die Zentrale zählt als Zentrale
                        self.meta[ws] = client_meta(ws, role)
                        if self.on_change:
                            await self.on_change()
        except WebSocketDisconnect:
            pass
        finally:
            self.clients.discard(ws)
            if self.meta.pop(ws, None) and self.on_change:
                await self.on_change()
