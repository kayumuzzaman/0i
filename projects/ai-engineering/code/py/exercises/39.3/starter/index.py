"""Exercise 39.3 Starter: Undo / Compensation Action Rollback Stack."""

from collections.abc import Callable
from typing import Any


class CompensationStack:
    def __init__(self) -> None:
        self.rollback_log: list[str] = []

    def push(self, action_name: str, compensate: Callable[[], str]) -> None:
        # TODO: Push compensating inverse operation
        pass

    @property
    def depth(self) -> int:
        return 0

    def rollback(self) -> dict[str, Any]:
        # TODO: Unwind stack in LIFO order and execute compensation callbacks
        return {"rolledBackCount": 0, "messages": []}
