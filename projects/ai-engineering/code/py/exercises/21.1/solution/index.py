"""Exercise 21.1 Solution: Idempotent Action Runner (Warm-up).

A key is recorded only after its action succeeds, with a fingerprint of the
payload it was used for. Reusing a key for a different payload is an error,
as the IETF Idempotency-Key draft says a server should answer with 422.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any, TypeVar

T = TypeVar("T")


class ActionRecord[T]:
    def __init__(self, key: str, result: T, reused: bool) -> None:
        self.key = key
        self.result = result
        self.reused = reused


def fingerprint(payload: object) -> str:
    """A stable fingerprint: JSON with object keys sorted at every level."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"))


class IdempotentRunner:
    def __init__(self) -> None:
        self.ledger: dict[str, tuple[str, Any]] = {}

    def run(self, key: str, action_fn: Callable[[], T], payload: object = None) -> ActionRecord[T]:
        print_ = fingerprint(payload)
        if key in self.ledger:
            seen_print, result = self.ledger[key]
            if seen_print != print_:
                raise ValueError(f"idempotency key {key} was used with a different payload")
            return ActionRecord(key=key, result=result, reused=True)

        # If the action raises, nothing is recorded, so a retry runs it again.
        result = action_fn()
        self.ledger[key] = (print_, result)
        return ActionRecord(key=key, result=result, reused=False)
