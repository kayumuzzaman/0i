"""Exercise 24.1: MCP JSON-RPC 2.0 Error Handler (Warm-up)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass
class JsonRpcError:
    code: int
    message: str
    data: Any = None


class JsonRpcValidator:
    def validate(self, raw: dict[str, Any]) -> JsonRpcError | None:
        # TODO: implement validation
        return None
