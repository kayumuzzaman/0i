"""Exercise 24.1 Solution: MCP JSON-RPC 2.0 Error Handler (Warm-up).

Revision 2026-07-28 has no handshake: every request states its version and the client's
capabilities in `params._meta`. `server/discover` is a normal method, and `initialize` is
an unknown one.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, cast

PROTOCOL_VERSION = "2026-07-28"
VERSION_KEY = "io.modelcontextprotocol/protocolVersion"
CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities"

# The methods that this server has.
METHODS = (
    "server/discover",
    "tools/list",
    "tools/call",
    "resources/list",
    "resources/read",
    "prompts/list",
    "prompts/get",
)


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

        if raw.get("id") is None:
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

        if method not in METHODS:
            error = JsonRpcError(code=-32601, message=f"Method not found: '{method}'.")
            # An old client cannot go on by itself, so tell it which version we speak.
            if method == "initialize":
                error.data = {"supported": [PROTOCOL_VERSION]}
            return error

        params = raw.get("params", {})
        if not isinstance(params, dict):
            return JsonRpcError(
                code=-32602,
                message="Invalid params: 'params' must be an object.",
            )

        given = cast("dict[str, Any]", params).get("_meta")
        meta = cast("dict[str, Any]", given) if isinstance(given, dict) else {}
        if not isinstance(meta.get(VERSION_KEY), str) or not isinstance(meta.get(CAPABILITIES_KEY), dict):
            return JsonRpcError(
                code=-32602,
                message="Invalid params: missing required _meta fields.",
            )

        return None
