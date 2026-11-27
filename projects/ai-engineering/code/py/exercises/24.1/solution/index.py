"""Exercise 24.1 Solution: MCP JSON-RPC 2.0 Error Handler (Warm-up)."""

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
        if raw.get("jsonrpc") != "2.0":
            return JsonRpcError(
                code=-32600,
                message="Invalid Request: 'jsonrpc' field must be '2.0'.",
            )

        if "id" not in raw or raw["id"] is None:
            return JsonRpcError(
                code=-32600,
                message="Invalid Request: 'id' field is required.",
            )

        method = raw.get("method")
        if not isinstance(method, str) or not method.strip():
            return JsonRpcError(
                code=-32600,
                message="Invalid Request: 'method' must be a non-empty string.",
            )

        known_prefixes = ("initialize", "tools/", "resources/", "prompts/")
        if not any(method.startswith(p) for p in known_prefixes):
            return JsonRpcError(
                code=-32601,
                message=f"Method not found: '{method}'.",
            )

        if "params" in raw and raw["params"] is not None and not isinstance(raw["params"], dict):
            return JsonRpcError(
                code=-32602,
                message="Invalid params: 'params' must be an object.",
            )

        return None
