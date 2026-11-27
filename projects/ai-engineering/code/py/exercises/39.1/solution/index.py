"""Exercise 39.1 Solution: Idempotency Key & Deduplication Store with TTL."""

import hashlib
import json
import time
from collections.abc import Callable
from typing import Any


class IdempotencyStore:
    def __init__(self) -> None:
        self._records: dict[str, dict[str, Any]] = {}

    @staticmethod
    def compute_hash(payload: Any) -> str:
        serialized = json.dumps(payload, sort_keys=True)
        return hashlib.sha256(serialized.encode("utf-8")).hexdigest()

    def process_action(
        self,
        key: str,
        payload: Any,
        action: Callable[[], Any],
        ttl_seconds: int = 300,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        if now_seconds is None:
            now_seconds = int(time.time())

        payload_hash = self.compute_hash(payload)
        existing = self._records.get(key)

        if existing:
            if now_seconds < existing["expires_at"]:
                if existing["payload_hash"] != payload_hash:
                    raise ValueError("Idempotency key reused with mismatched payload")
                return {"result": existing["result"], "fromCache": True}
            del self._records[key]

        res = action()
        self._records[key] = {
            "key": key,
            "payload_hash": payload_hash,
            "result": res,
            "expires_at": now_seconds + ttl_seconds,
        }
        return {"result": res, "fromCache": False}
