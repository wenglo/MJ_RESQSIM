"""Hintergrund-Tasks, die nicht vom Garbage Collector abgeräumt werden dürfen.

asyncio hält nur eine schwache Referenz auf Tasks aus create_task(); ohne eigene Referenz kann ein
laufender Task verschwinden (siehe Python-Doku zu asyncio.create_task).
"""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from typing import Any

_background: set[asyncio.Task[Any]] = set()


def spawn(coro: Coroutine[Any, Any, Any]) -> asyncio.Task[Any]:
    """Startet coro als Task und hält eine Referenz, bis er fertig ist."""
    task = asyncio.create_task(coro)
    _background.add(task)
    task.add_done_callback(_background.discard)
    return task
