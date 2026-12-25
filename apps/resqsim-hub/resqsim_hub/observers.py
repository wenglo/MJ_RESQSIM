"""Observer roles for the audience: people watching get a role on their phone and note what they see.

A round belongs to one run of a scenario. The controlling instructor announces it (prep → run → ended); the hub hands
out the roles and keeps the notes. Only the instructor gets to see them: never put them into the state of /hub or /sim,
into recordings or into the diagnostics. Phones may have a wrong clock – they send how long ago a tap was.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import re
import secrets
import time
from collections import deque
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

from .access import INSTRUCTOR
from .relay import OnChange, client_meta, ws_by_token, ws_level

#: assigned evenly, in this order; the CPR clock ("clock") comes first and only with cardiac arrest
ROLES = ("lead", "good", "talk")
STATES = ("prep", "run", "ended")
ROLE_AWAY_MS = 60_000        # a phone gone longer no longer holds its role against others
LIVE_MS = 90_000             # the instructor repeats the announcement every 20 s; silent for longer = round abandoned
FORGET_MS = 3_600_000        # unused phones: kept this long so that they change role even after a locked screen
EARLY_MS = 2_000             # tolerance before the start of the scenario
MAX_AGO_MS = 6 * 3_600_000
MAX_AGE_MS = 12 * 3_600_000   # a round left over from an earlier day (instructor page closed without finishing)
MAX_TEXT = 200
MAX_NOTES = 60
MAX_TAPS = 200
MAX_PHONES = 60
MAX_KNOWN = 300
RATE = 5                     # messages per second and phone; more are answered later, never lost
ITEM_ID = re.compile(r"[A-Za-z0-9_-]{8,24}")
ROUND_ID = re.compile(r"[A-Za-z0-9_-]{8,40}")


def now_ms() -> int:
    return int(time.time() * 1000)


@dataclass
class Item:
    id: str
    kind: str
    text: str
    t: int


@dataclass
class Phone:
    id: str
    role: str | None = None
    last: str | None = None
    items: list[Item] = field(default_factory=list)
    #: when it left (None: connected)
    gone: int | None = None


class ObserverRounds:
    """Rounds, roles and notes – pure logic, saved in data/observers.json (survives a restart in mid-exercise)."""

    def __init__(self, path: Path, clock: Callable[[], int] = now_ms) -> None:
        self.path = path
        self.clock = clock
        self._reset()
        if path.exists():
            try:
                self._load(json.loads(path.read_text(encoding="utf-8")))
            except Exception:
                self._reset()
            if self.round is None:
                with contextlib.suppress(OSError):
                    path.unlink(missing_ok=True)

    def _reset(self) -> None:
        self.round: str | None = None
        self.state = "idle"
        self.arrest = False
        #: when this hub opened the round: tells the instructor that it was lost and started afresh
        self.opened: int | None = None
        self.started: int | None = None
        self.ended: int | None = None
        #: last announcement by the instructor; None after a restart, until the instructor is back
        self.told: int | None = None
        self.phones: dict[str, Phone] = {}

    def _load(self, d: dict[str, Any]) -> None:
        now = self.clock()
        if not ROUND_ID.fullmatch(d["round"]) or d["state"] not in STATES:
            raise ValueError("round")
        if now - d["opened"] > MAX_AGE_MS:
            raise ValueError("too old")
        self.phones = {k: Phone(p["id"], p["role"], p["last"], [Item(**i) for i in p["items"]], now)
                       for k, p in d["phones"].items()}
        self.round, self.state, self.arrest = d["round"], d["state"], bool(d["arrest"])
        self.opened, self.started, self.ended = d["opened"], d["started"], d["ended"]

    def _save(self) -> None:
        if self.round is None:
            return
        data = {"round": self.round, "state": self.state, "arrest": self.arrest, "opened": self.opened,
                "started": self.started, "ended": self.ended,
                "phones": {k: asdict(p) for k, p in self.phones.items()}}
        with contextlib.suppress(OSError):  # disk full: the round goes on in memory
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data), encoding="utf-8")
            tmp.replace(self.path)

    # ── round ──
    def set_round(self, rid: str, state: str, arrest: bool) -> None:
        now = self.clock()
        if rid != self.round:
            if state == "ended":  # old debriefing of an instructor who reconnects: nothing left to observe
                return
            self.round, self.state, self.arrest, self.opened, self.started, self.ended = rid, "prep", arrest, now, None, None
            self.phones = {k: p for k, p in self.phones.items() if p.gone is None or now - p.gone < FORGET_MS}
            for p in self.phones.values():
                p.last, p.role, p.items = p.role or p.last, None, []
            here = [p for p in self.phones.values() if p.gone is None]
            if arrest and here:
                next((p for p in here if p.last != "clock"), here[0]).role = "clock"
        self.told = now
        if STATES.index(state) > STATES.index(self.state):
            self.state = state
            if self.started is None:
                self.started = now
            if state == "ended":
                self.ended = now
        for p in self.phones.values():
            if p.gone is None:  # also those who came while the instructor was away
                self._assign(p)
        self._save()

    def close(self, rid: str) -> bool:
        """End of the exercise: delete everything noted. False if another round is open."""
        if rid != self.round:
            return False
        phones = self.phones
        self._reset()
        for p in phones.values():
            p.last, p.role, p.items = p.role or p.last, None, []
        self.phones = phones
        with contextlib.suppress(OSError):
            self.path.unlink(missing_ok=True)
        return True

    # ── phones ──
    def _present(self, p: Phone) -> bool:
        return p.gone is None or self.clock() - p.gone <= ROLE_AWAY_MS

    def _assign(self, p: Phone) -> None:
        # nothing (left) to observe: no new role after the end or in a round its instructor has abandoned
        if p.role or self.round is None or self.state == "ended" or self.told is None or self.clock() - self.told > LIVE_MS:
            return
        held = [x.role for x in self.phones.values() if x.role and self._present(x)]
        if self.arrest and "clock" not in held:
            p.role = "clock"
            return
        # the circle starts behind the role of the last round: with three phones all three roles stay covered
        i = ROLES.index(p.last) + 1 if p.last in ROLES else 0
        order = [r for r in (*ROLES[i:], *ROLES[:i]) if r != p.last]
        p.role = min(order, key=held.count)

    def join(self, key: str | None) -> str | None:
        """A phone connects: its key (a new one if unknown), None if all places are taken."""
        p = self.phones.get(key) if key else None
        if (p is None or not self._present(p)) and sum(map(self._present, self.phones.values())) >= MAX_PHONES:
            return None
        if p is None:
            if len(self.phones) >= MAX_KNOWN:
                idle = [k for k, x in self.phones.items() if not self._present(x) and not x.items]
                if not idle:
                    return None
                del self.phones[idle[0]]
            key, p = secrets.token_urlsafe(16), Phone(secrets.token_hex(4))
            self.phones[key] = p
        p.gone = None
        self._assign(p)
        self._save()
        return key

    def leave(self, key: str) -> None:
        if p := self.phones.get(key):
            p.gone = self.clock()

    # ── notes ──
    def put(self, key: str, rid: str, iid: str, kind: str, text: str, ago: int) -> bool:
        """New note, or new text for an own one (kind and time stay: sending again changes nothing)."""
        p = self.phones.get(key)
        if p is None or p.role is None or rid != self.round or self.started is None:
            return False
        text = text.strip()[:MAX_TEXT]
        if old := next((i for i in p.items if i.id == iid), None):
            old.text = text
            self._save()
            return True
        if not ITEM_ID.fullmatch(iid) or not 0 <= ago <= MAX_AGO_MS:
            return False
        if kind not in (("on", "off", "note") if p.role == "clock" else ("good", "improve", "note")):
            return False
        tap = kind in ("on", "off")
        if sum((i.kind in ("on", "off")) == tap for i in p.items) >= (MAX_TAPS if tap else MAX_NOTES):
            return False
        now = self.clock()
        t = now - ago
        if not self.started - EARLY_MS <= t <= (self.ended or now):
            return False
        p.items.append(Item(iid, kind, text, t))
        self._save()
        return True

    def delete(self, key: str, rid: str, iid: str) -> bool:
        p = self.phones.get(key)
        if p is None or rid != self.round:
            return False
        p.items = [i for i in p.items if i.id != iid]
        self._save()
        return True

    # ── views ──
    def phone_view(self, key: str) -> dict[str, Any]:
        now, p = self.clock(), self.phones[key]
        return {"you": {"key": key, "role": p.role, "round": self.round, "state": self.state,
                        "elapsed": now - self.started if self.started is not None else None},
                "items": [{"id": i.id, "kind": i.kind, "text": i.text, "ago": now - i.t}
                          for i in sorted(p.items, key=lambda i: i.t)]}

    def instructor_view(self) -> dict[str, Any]:
        here = [p.role for p in self.phones.values() if p.gone is None]
        items = [{"id": f"{p.id}-{i.id}", "phone": p.id, "role": p.role, "kind": i.kind, "text": i.text, "t": i.t}
                 for p in self.phones.values() for i in p.items]
        return {"now": self.clock(), "round": self.round, "opened": self.opened, "counts": {r: here.count(r) for r in (*ROLES, "clock")},
                "items": sorted(items, key=lambda i: i["t"])}


class ObserverChannel:
    """WebSocket /observe: phones of the observers and the instructor. Separate from /sim (controls the device) and /hub
    (its state goes to the whole audience)."""

    def __init__(self, rounds: ObserverRounds) -> None:
        self.rounds = rounds
        self.phones: dict[str, WebSocket] = {}
        self.instructors: set[WebSocket] = set()
        self.meta: dict[WebSocket, dict[str, Any]] = {}
        self.on_change: OnChange = None

    def page_clients(self) -> list[dict[str, Any]]:
        return list(self.meta.values())

    @staticmethod
    async def _send(ws: WebSocket, msg: Any) -> None:
        with contextlib.suppress(Exception):  # gone: its own handler cleans up
            await ws.send_text(json.dumps(msg))

    async def push(self) -> None:
        """Everything noted so far → instructor"""
        view = self.rounds.instructor_view()
        for ws in list(self.instructors):
            await self._send(ws, view)

    async def set_round(self, rid: str, state: str, arrest: bool) -> None:
        self.rounds.set_round(rid, state, arrest)
        await self._push_all()

    async def close_round(self, rid: str) -> bool:
        done = self.rounds.close(rid)
        if done:
            await self._push_all()
        return done

    async def _push_all(self) -> None:
        for key, ws in list(self.phones.items()):
            await self._send(ws, self.rounds.phone_view(key))
        await self.push()

    async def kick(self) -> int:
        """New session: disconnect pages signed in with a session key."""
        n = 0
        for ws in [*self.phones.values(), *self.instructors]:
            if ws_by_token(ws):
                n += 1
                with contextlib.suppress(Exception):
                    await ws.close(code=4401)
        return n

    async def handle(self, ws: WebSocket) -> None:
        await ws.accept()
        key: str | None = None
        recent: deque[float] = deque(maxlen=RATE)
        try:
            while True:
                raw = await ws.receive_text()
                if len(recent) == RATE and (wait := recent[0] + 1 - time.monotonic()) > 0:
                    await asyncio.sleep(wait)
                recent.append(time.monotonic())
                try:
                    m = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(m, dict):
                    continue
                if key is not None:
                    await self._phone_message(ws, key, m)
                elif ws in self.instructors:
                    continue
                elif m.get("hello") == "instructor":
                    if ws_level(ws) < INSTRUCTOR:
                        await ws.close(code=4403)
                        return
                    self.instructors.add(ws)
                    await self._send(ws, self.rounds.instructor_view())
                elif m.get("hello") == "observer":
                    key = self.rounds.join(m["key"] if isinstance(m.get("key"), str) else None)
                    if key is None:
                        await self._send(ws, {"full": True})
                        await ws.close(code=4429)
                        return
                    old, self.phones[key] = self.phones.get(key), ws
                    if old:  # same phone in another tab
                        with contextlib.suppress(Exception):
                            await old.close(code=4409)
                    self.meta[ws] = client_meta(ws, "observer")
                    await self._send(ws, self.rounds.phone_view(key))
                    await self._changed()
        except WebSocketDisconnect:
            pass
        finally:
            self.instructors.discard(ws)
            if key is not None and self.phones.get(key) is ws:
                del self.phones[key]
                self.rounds.leave(key)
            if self.meta.pop(ws, None):
                await self._changed()

    async def _phone_message(self, ws: WebSocket, key: str, m: dict[str, Any]) -> None:
        put, rem = m.get("put"), m.get("del")
        b = put if isinstance(put, dict) else rem
        if not isinstance(b, dict) or not isinstance(b.get("round"), str) or not isinstance(b.get("id"), str):
            return
        if b is put:
            if type(b.get("ago")) is not int or not isinstance(b.get("text"), str) or not isinstance(b.get("kind"), str):
                return
            done = self.rounds.put(key, b["round"], b["id"], b["kind"], b["text"], b["ago"])
        else:
            done = self.rounds.delete(key, b["round"], b["id"])
        await self._send(ws, {"ack" if done else "reject": b["id"]})
        if done:
            await self.push()

    async def _changed(self) -> None:
        await self.push()
        if self.on_change:
            await self.on_change()
