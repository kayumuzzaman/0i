"""Exercise 39.1 Starter: Idempotency Key & Deduplication Store with TTL."""

from collections.abc import Callable
from typing import Any


class IdempotencyStore:
    def __init__(self) -> None:
        pass

    @staticmethod
    def compute_hash(payload: Any) -> str:
        return ""

    def process_action(
        self,
        key: str,
        payload: Any,
        action: Callable[[], Any],
        ttl_seconds: int = 300,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        # TODO: Implement idempotency deduplication with payload hash and TTL validation
        return {"result": action(), "fromCache": False}
