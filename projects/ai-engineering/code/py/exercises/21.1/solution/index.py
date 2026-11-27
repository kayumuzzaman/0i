"""Exercise 21.1 Solution: Idempotent Action Runner (Warm-up)."""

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

    def run(self, key: str, action_fn: Callable[[], T]) -> ActionRecord[T]:
        if key in self.ledger:
            return ActionRecord(key=key, result=self.ledger[key], reused=True)

        result = action_fn()
        self.ledger[key] = result
        return ActionRecord(key=key, result=result, reused=False)
