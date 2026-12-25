"""Observer roles (observers.py): rounds, role assignment, notes, limits.

Run:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import io
import json
import tempfile
import unittest
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any
from unittest import mock

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from resqsim_hub import access
from resqsim_hub import app as appmod
from resqsim_hub.observers import LIVE_MS, ObserverRounds
from resqsim_hub.settings import load_settings

R1, R2 = "round-0001", "round-0002"


class TestRounds(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "observers.json"
        self.now = 100_000
        self.r = self.load()

    def load(self) -> ObserverRounds:
        return ObserverRounds(self.path, clock=lambda: self.now)

    def join(self, n: int) -> list[str]:
        keys = [self.r.join(None) for _ in range(n)]
        self.assertNotIn(None, keys)
        return [k for k in keys if k]

    def role(self, key: str) -> str | None:
        return self.r.phone_view(key)["you"]["role"]

    def started(self, n: int = 1, arrest: bool = False) -> list[str]:
        keys = self.join(n)
        self.r.set_round(R1, "run", arrest)
        return keys

    def texts(self) -> list[str]:
        return [i["text"] for i in self.r.instructor_view()["items"]]

    # ── rounds that must not get lost ──
    def test_end_of_unknown_round_opens_nothing(self) -> None:
        # an instructor reconnects with an old debriefing while another one has prepared the next scenario
        self.join(1)
        self.r.set_round(R2, "prep", False)
        self.r.set_round(R1, "ended", False)
        self.assertEqual(self.r.instructor_view()["round"], R2)

    def test_view_tells_a_round_started_afresh(self) -> None:
        self.started()
        opened = self.r.instructor_view()["opened"]
        self.now += 5000
        self.r.set_round(R1, "ended", False)
        self.r = self.load()
        self.assertEqual(self.r.instructor_view()["opened"], opened)
        self.path.write_text("{", encoding="utf-8")
        self.r = self.load()
        self.r.set_round(R1, "run", False)
        self.assertNotEqual(self.r.instructor_view()["opened"], opened)

    def test_failed_write_keeps_the_last_file(self) -> None:
        self.started()
        before = self.path.read_text(encoding="utf-8")
        real = Path.write_text

        def torn(p: Path, data: str, **kw: Any) -> int:
            real(p, data[:5], **kw)
            raise OSError("power lost")

        with mock.patch.object(Path, "write_text", torn):
            self.r.set_round(R1, "ended", False)
        self.assertEqual(self.path.read_text(encoding="utf-8"), before)

    def test_round_of_an_earlier_day_is_forgotten(self) -> None:
        self.started()
        self.now += 13 * 3_600_000
        self.assertIsNone(self.load().instructor_view()["round"])
        self.assertFalse(self.path.exists())

    # ── roles ──
    def test_no_role_without_round(self) -> None:
        you = self.r.phone_view(self.join(1)[0])["you"]
        self.assertEqual((you["role"], you["round"], you["state"], you["elapsed"]), (None, None, "idle", None))

    def test_first_phone_gets_cpr_clock_in_arrest(self) -> None:
        self.assertEqual([self.role(k) for k in self.started(4, arrest=True)], ["clock", "lead", "good", "talk"])

    def test_no_clock_without_arrest(self) -> None:
        self.assertEqual([self.role(k) for k in self.started(4)], ["lead", "good", "talk", "lead"])

    def test_phones_joining_later_get_a_role_at_once(self) -> None:
        self.r.set_round(R1, "prep", True)
        self.assertEqual([self.role(k) for k in self.join(3)], ["clock", "lead", "good"])

    def test_thirty_phones_are_spread_evenly(self) -> None:
        n = Counter(self.role(k) for k in self.started(30, arrest=True))
        self.assertEqual(n["clock"], 1)
        self.assertEqual(sorted(n[r] for r in ("lead", "good", "talk")), [9, 10, 10])
        self.assertEqual(self.r.instructor_view()["counts"], dict(n))

    def test_role_survives_reload(self) -> None:
        keys = self.started(3)
        before = [self.role(k) for k in keys]
        for k in keys:
            self.r.leave(k)
        self.now += 300_000
        self.assertEqual([self.r.join(k) for k in reversed(keys)], list(reversed(keys)))
        self.assertEqual([self.role(k) for k in keys], before)

    def test_next_round_changes_role(self) -> None:
        keys = self.started(3)
        before = [self.role(k) for k in keys]
        self.r.set_round(R2, "prep", False)
        after = [self.role(k) for k in keys]
        self.assertTrue(all(a != b for a, b in zip(before, after, strict=True)))
        self.assertEqual(set(after), {"lead", "good", "talk"})

    def test_cpr_clock_moves_on_in_the_next_round(self) -> None:
        keys = self.started(3, arrest=True)
        self.r.set_round(R2, "prep", True)
        self.assertEqual(self.role(keys[1]), "clock")
        self.assertNotEqual(self.role(keys[0]), "clock")

    def test_phone_locked_between_rounds_still_changes_role(self) -> None:
        a = self.started(1)[0]
        self.r.leave(a)
        self.r.set_round(R2, "prep", False)
        self.now += 120_000
        self.r.set_round(R2, "prep", False)  # repeated by the instructor
        self.assertEqual(self.r.join(a), a)
        self.assertEqual(self.role(a), "good")

    def test_spare_clock_after_60_s(self) -> None:
        first = self.started(1, arrest=True)[0]
        self.r.leave(first)
        self.now += 59_000
        self.assertNotEqual(self.role(self.join(1)[0]), "clock")
        self.now += 2_000
        self.assertEqual(self.role(self.join(1)[0]), "clock")
        self.r.join(first)
        self.assertEqual(self.role(first), "clock")

    # ── round ──
    def test_round_never_goes_back(self) -> None:
        k = self.started()[0]
        self.r.set_round(R1, "ended", False)
        self.r.set_round(R1, "run", False)
        self.assertEqual(self.r.phone_view(k)["you"]["state"], "ended")

    def test_same_round_keeps_start_and_items(self) -> None:
        k = self.started()[0]
        self.r.put(k, R1, "item-0001", "good", "a", 0)
        self.now += 5000
        self.r.set_round(R1, "run", False)
        self.assertEqual(self.r.phone_view(k)["you"]["elapsed"], 5000)
        self.assertEqual(self.texts(), ["a"])

    def test_new_round_drops_items(self) -> None:
        k = self.started()[0]
        self.r.put(k, R1, "item-0001", "good", "a", 0)
        self.r.set_round(R2, "prep", False)
        self.assertEqual(self.texts(), [])

    def test_close_only_own_round_and_deletes_file(self) -> None:
        k = self.started()[0]
        self.assertFalse(self.r.close(R2))
        self.assertTrue(self.path.exists())
        self.assertTrue(self.r.close(R1))
        self.assertFalse(self.path.exists())
        self.assertEqual(self.r.phone_view(k)["you"]["state"], "idle")

    def test_restart_keeps_round(self) -> None:
        k = self.started()[0]
        self.r.put(k, R1, "item-0001", "good", "a", 0)
        role = self.role(k)
        self.r = self.load()
        self.assertEqual(self.r.join(k), k)
        self.assertEqual(self.role(k), role)
        self.assertEqual(self.texts(), ["a"])

    def test_nobody_new_gets_a_role_after_the_end(self) -> None:
        old = self.r.join(None)
        self.r.set_round(R1, "run", False)
        self.r.set_round(R1, "ended", False)
        role = self.r.phone_view(old)["you"]["role"]
        self.r.leave(old)
        self.assertEqual(self.r.join(old), old)
        self.assertEqual(self.r.phone_view(old)["you"]["role"], role)
        self.assertIsNone(self.r.phone_view(self.r.join(None))["you"]["role"])

    def test_nobody_new_gets_a_role_from_an_abandoned_round(self) -> None:
        self.r.set_round(R1, "run", False)
        self.now += LIVE_MS + 1
        k = self.r.join(None)
        self.assertIsNone(self.r.phone_view(k)["you"]["role"])
        self.r.set_round(R1, "run", False)  # the instructor is back
        self.assertIsNotNone(self.r.phone_view(k)["you"]["role"])

    def test_restart_waits_for_the_instructor(self) -> None:
        self.r.set_round(R1, "run", False)
        again = ObserverRounds(self.r.path, lambda: self.now)
        k = again.join(None)
        self.assertIsNone(again.phone_view(k)["you"]["role"])
        again.set_round(R1, "run", False)
        self.assertIsNotNone(again.phone_view(k)["you"]["role"])

    def test_broken_file_starts_empty(self) -> None:
        for bad in ("{kaputt", "[]", '{"round": 5, "phones": {"a": 1}}'):
            self.path.write_text(bad, encoding="utf-8")
            self.assertIsNone(self.load().instructor_view()["round"])

    # ── notes ──
    def test_time_comes_from_the_hub(self) -> None:
        k = self.started()[0]
        self.now = 110_000
        self.assertTrue(self.r.put(k, R1, "item-0001", "good", "a", 4000))
        self.assertEqual(self.r.instructor_view()["items"][0]["t"], 106_000)
        self.assertEqual(self.r.phone_view(k)["items"][0]["ago"], 4000)

    def test_late_item_after_end_is_accepted(self) -> None:
        k = self.started()[0]
        self.now = 200_000
        self.r.set_round(R1, "ended", False)
        self.now = 260_000
        self.assertTrue(self.r.put(k, R1, "item-0001", "good", "a", 70_000))
        self.assertFalse(self.r.put(k, R1, "item-0002", "good", "b", 10_000))
        self.assertTrue(self.r.put(k, R1, "item-0001", "good", "a2", 70_000))
        self.assertEqual(self.texts(), ["a2"])

    def test_item_of_old_round_is_rejected(self) -> None:
        k = self.started()[0]
        self.r.set_round(R2, "run", False)
        self.assertFalse(self.r.put(k, R1, "item-0001", "good", "a", 0))

    def test_prep_accepts_nothing(self) -> None:
        self.r.set_round(R1, "prep", False)
        self.assertFalse(self.r.put(self.join(1)[0], R1, "item-0001", "good", "a", 0))

    def test_item_before_the_start_is_rejected(self) -> None:
        self.assertFalse(self.r.put(self.started()[0], R1, "item-0001", "good", "a", 5000))

    def test_kind_must_fit_role(self) -> None:
        clock, lead = self.started(2, arrest=True)
        for key, kind, ok in ((clock, "on", True), (clock, "off", True), (clock, "note", True), (clock, "good", False),
                              (lead, "good", True), (lead, "improve", True), (lead, "note", True), (lead, "on", False), (lead, "x", False)):
            with self.subTest(kind=kind, ok=ok):
                self.assertEqual(self.r.put(key, R1, f"item-{kind}-{key[:6]}", kind, "", 0), ok)

    def test_resend_does_not_duplicate(self) -> None:
        k = self.started()[0]
        self.r.put(k, R1, "item-0001", "good", "a", 0)
        self.now += 9000
        self.assertTrue(self.r.put(k, R1, "item-0001", "improve", "b", 0))
        items = self.r.instructor_view()["items"]
        self.assertEqual([(i["t"], i["kind"], i["text"]) for i in items], [(100_000, "good", "b")])

    def test_other_phones_items_are_out_of_reach(self) -> None:
        a, b = self.started(2)
        self.r.put(a, R1, "item-0001", "good", "von a", 0)
        self.r.delete(b, R1, "item-0001")
        self.r.put(b, R1, "item-0001", "good", "von b", 0)
        self.assertEqual(sorted(self.texts()), ["von a", "von b"])
        self.assertEqual([i["text"] for i in self.r.phone_view(b)["items"]], ["von b"])
        self.assertEqual(len({i["id"] for i in self.r.instructor_view()["items"]}), 2)

    def test_delete_own_item(self) -> None:
        k = self.started()[0]
        self.r.put(k, R1, "item-0001", "good", "a", 0)
        self.assertTrue(self.r.delete(k, R1, "item-0001"))
        self.assertEqual(self.texts(), [])

    def test_instructor_never_gets_the_secret_key(self) -> None:
        k = self.started()[0]
        self.r.put(k, R1, "item-0001", "good", "a", 0)
        self.assertNotIn(k, str(self.r.instructor_view()))

    def test_limits(self) -> None:
        clock = self.started(1, arrest=True)[0]
        self.assertTrue(all(self.r.put(clock, R1, f"note-{i:04}", "note", "x" * 300, 0) for i in range(60)))
        self.assertFalse(self.r.put(clock, R1, "note-0060", "note", "", 0))
        self.assertTrue(all(self.r.put(clock, R1, f"tap--{i:04}", "on" if i % 2 else "off", "", 0) for i in range(200)))
        self.assertFalse(self.r.put(clock, R1, "tap--0200", "on", "", 0))
        self.assertEqual(max(len(t) for t in self.texts()), 200)
        self.join(59)
        self.assertIsNone(self.r.join(None))
        self.assertEqual(self.r.join(clock), clock)

    def test_bad_values_are_rejected(self) -> None:
        k = self.started()[0]
        for iid, ago in (("kurz", 0), ("mit leer zeichen", 0), ("x" * 25, 0), ("item-0001", -1), ("item-0001", 7 * 3_600_000)):
            with self.subTest(iid=iid, ago=ago):
                self.assertFalse(self.r.put(k, R1, iid, "good", "", ago))


A, B = "geraet-a-1234", "geraet-b-1234"
SECRET = "geheim-42"


def recv(ws: Any, key: str, until: Any = None) -> Any:
    """Next message with this key (until: the first one that fits)."""
    for _ in range(80):
        m = json.loads(ws.receive_text())
        if key in m and (until is None or until(m)):
            return m
    raise AssertionError(f"no message {key!r}")


class TestChannel(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        data = appmod.DATA_DIR
        self.addCleanup(lambda: setattr(appmod, "DATA_DIR", data))
        appmod.DATA_DIR = Path(tmp.name)
        self.app = appmod.create_app(load_settings())
        self.tokens = json.loads((Path(tmp.name) / "session.json").read_text())["tokens"]
        self.n = 0

    def client(self, role: str | None = None) -> TestClient:
        self.n += 1
        c = TestClient(self.app, client=(f"192.168.77.{50 + self.n}", 1), follow_redirects=False)
        if role:
            c.cookies.set(access.AUTH_COOKIE, self.tokens[role])
        return c

    def laptop(self) -> TestClient:
        return TestClient(self.app, client=("127.0.0.1", 50000))

    def open(self, c: TestClient, path: str, **hello: Any) -> Any:
        ws = c.websocket_connect(path).__enter__()
        self.addCleanup(lambda: ws.__exit__(None, None, None))
        ws.send_text(json.dumps(hello))
        return ws

    def phone(self, **kw: Any) -> tuple[Any, dict[str, Any]]:
        ws = self.open(self.client(), "/observe", hello="observer", **kw)
        return ws, recv(ws, "you")["you"]

    def round(self, state: str = "run", arrest: bool = False, rid: str = R1) -> None:
        r = self.laptop().put("/api/observers/round", json={"id": rid, "state": state, "arrest": arrest})
        self.assertEqual(r.status_code, 200, r.text)

    @staticmethod
    def put(ws: Any, iid: str, text: str = "", **kw: Any) -> None:
        ws.send_text(json.dumps({"put": {"round": R1, "id": iid, "kind": "good", "text": text, "ago": 0, **kw}}))

    def test_viewer_cannot_listen_as_instructor(self) -> None:
        for role in (None, "monitor"):
            ws = self.open(self.client(role), "/observe", hello="instructor")
            with self.assertRaises(WebSocketDisconnect) as e:
                ws.receive_text()
            self.assertEqual(e.exception.code, 4403)

    def test_only_the_controlling_instructor_sets_the_round(self) -> None:
        body = {"id": R1, "state": "run", "arrest": False}
        self.assertEqual(self.client().put("/api/observers/round", json=body).status_code, 401)
        a, b = self.client("instructor"), self.client("instructor")
        self.assertTrue(recv(self.open(a, "/sim", hello="instructor", id=A), "control")["control"]["mine"])
        self.open(b, "/sim", hello="instructor", id=B)
        self.assertEqual(b.put("/api/observers/round", json=body, headers={"X-Resqsim-Client": B}).status_code, 403)
        self.assertEqual(a.put("/api/observers/round", json=body, headers={"X-Resqsim-Client": A}).status_code, 200)

    def test_bad_round_is_refused(self) -> None:
        for body in ({}, {"id": R1, "state": "idle"}, {"id": "x", "state": "run"}, {"id": 5, "state": "run"}, {"id": R1, "state": ["run"]}):
            with self.subTest(body=body):
                self.assertEqual(self.laptop().put("/api/observers/round", json=body).status_code, 400)

    def test_phone_follows_the_round(self) -> None:
        ws, you = self.phone()
        self.assertEqual(you["state"], "idle")
        self.round("prep")
        self.assertEqual(recv(ws, "you")["you"]["role"], "lead")
        self.round("run")
        self.assertEqual(recv(ws, "you")["you"]["state"], "run")
        self.assertEqual(self.laptop().delete(f"/api/observers/round/{R1}").status_code, 200)
        self.assertEqual(recv(ws, "you")["you"]["state"], "idle")

    def test_note_reaches_instructor_only(self) -> None:
        self.round()
        ins = self.open(self.client("instructor"), "/observe", hello="instructor")
        self.assertEqual(recv(ins, "items")["items"], [])
        p1, _ = self.phone()
        p2, _ = self.phone()
        self.put(p1, "item-0001", SECRET)
        recv(p1, "ack")
        got = recv(ins, "items", lambda m: m["items"])
        self.assertEqual(got["items"][0]["text"], SECRET)
        self.assertEqual(got["counts"]["lead"], 1)
        # nothing of it anywhere else
        self.put(p2, "item-0002", "anderes")
        other = [p2.receive_text() for _ in range(1)]
        self.round("ended")
        other.append(p2.receive_text())
        self.assertNotIn(SECRET, "".join(other))
        lap = self.laptop()
        self.assertNotIn(SECRET, lap.get("/api/info").text + lap.get("/api/system").text)
        with zipfile.ZipFile(io.BytesIO(lap.get("/api/system/diagnostics.zip").content)) as z:
            self.assertNotIn(SECRET, "".join(z.read(n).decode("utf-8", "replace") for n in z.namelist()))

    def test_burst_after_reconnect_is_kept(self) -> None:
        self.round()
        ws, _ = self.phone()
        for i in range(12):
            self.put(ws, f"item-{i:04}")
        self.assertEqual([recv(ws, "ack")["ack"] for _ in range(12)], [f"item-{i:04}" for i in range(12)])

    def test_malformed_messages_are_ignored(self) -> None:
        self.round()
        ws, _ = self.phone()
        for bad in ("{", "[]", '"x"', "5", '{"put":5}', '{"put":{"ago":"a"}}', '{"del":[]}', '{"hello":"instructor"}', "ping"):
            ws.send_text(bad)
        self.put(ws, "item-0001", ago=True)
        self.put(ws, "item-0002")
        self.assertEqual(recv(ws, "ack")["ack"], "item-0002")

    def test_rejected_note_is_reported(self) -> None:
        self.round("prep")
        ws, _ = self.phone()
        self.put(ws, "item-0001")
        self.assertEqual(recv(ws, "reject")["reject"], "item-0001")

    def test_second_tab_replaces_the_first(self) -> None:
        self.round()
        first, you = self.phone()
        _, again = self.phone(key=you["key"])
        self.assertEqual(again["key"], you["key"])
        with self.assertRaises(WebSocketDisconnect) as e:
            first.receive_text()
        self.assertEqual(e.exception.code, 4409)
        ins = self.open(self.client("instructor"), "/observe", hello="instructor")
        self.assertEqual(recv(ins, "counts")["counts"]["lead"], 1)

    def test_presence_counts_observers_without_filling_the_log(self) -> None:
        self.phone()
        self.phone()
        info = self.laptop().get("/api/system").json()
        self.assertEqual(info["presence"]["observer"], 2)
        self.assertFalse([e for e in info["events"] if "eobacht" in e["text"] or "observer" in e["text"]])
