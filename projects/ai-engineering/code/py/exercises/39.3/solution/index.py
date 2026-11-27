"""Exercise 39.3 Solution: Undo / Compensation Action Rollback Stack."""

from collections.abc import Callable
from typing import Any


class CompensationStack:
    def __init__(self) -> None:
        self._stack: list[tuple[str, Callable[[], str]]] = []
        self.rollback_log: list[str] = []

    def push(self, action_name: str, compensate: Callable[[], str]) -> None:
        self._stack.append((action_name, compensate))

    @property
    def depth(self) -> int:
        return len(self._stack)

    def rollback(self) -> dict[str, Any]:
        messages: list[str] = []
        count = len(self._stack)

        while self._stack:
            name, compensate_fn = self._stack.pop()
            msg = compensate_fn()
            messages.append(f"Compensated [{name}]: {msg}")
            self.rollback_log.append(msg)

        return {"rolledBackCount": count, "messages": messages}
