"""Exercise 21.1: Idempotent Action Runner (Warm-up)."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, TypeVar

T = TypeVar("T")


class ActionRecord[T]:
    def __init__(self, key: str, result: T, reused: bool) -> None:
        self.key = key
        self.result = result
        self.reused = reused


class IdempotentRunner:
    def __init__(self) -> None:
        self.ledger: dict[str, Any] = {}

    def run(self, key: str, action_fn: Callable[[], T], payload: object = None) -> ActionRecord[T]:
        # TODO: Implement the idempotency check and storage. A key reused with a
        # different payload raises ValueError; a failed action is not recorded.
        result = action_fn()
        return ActionRecord(key=key, result=result, reused=False)
