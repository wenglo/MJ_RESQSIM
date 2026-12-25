"""Observer roles (observers.py): rounds, role assignment, notes, limits.

Run:  cd apps/resqsim-hub && .venv\\Scripts\\python -m unittest discover -s tests -v
"""
from __future__ import annotations

import tempfile
import unittest
from collections import Counter
from pathlib import Path

from resqsim_hub.observers import ObserverRounds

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
