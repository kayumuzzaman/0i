"""Chapter 24 Example: MCP 2026-07-28 — stateless, per-request versioning.

Teaching stand-in: this is an in-process JSON-RPC handler so the wire shape can
be inspected offline. A real deployment binds these same messages to stdio or
Streamable HTTP; no transport is opened here. In 2026-07-28 there is no
`initialize` handshake: every request carries its version in `_meta`.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, cast

MCP_VERSION = "2026-07-28"
SUPPORTED_VERSIONS = (MCP_VERSION,)
# How long a client may reuse a list, and whether a shared cache may serve it to others.
CACHE_HINTS = {"ttlMs": 300_000, "cacheScope": "public"}


@dataclass
class JsonRpcRequest:
    jsonrpc: str
    id: str | int
    method: str
    params: dict[str, Any] | None = None


@dataclass
class JsonRpcResponse:
    jsonrpc: str
    id: str | int
    result: Any | None = None
    error: dict[str, Any] | None = None


class McpServer:
    def __init__(self) -> None:
        self.server_info = {"name": "kestrel-incident-server", "version": "1.0.0"}
        self.tools = [
            {
                "name": "search_incidents",
                "description": "Search active incidents by service or severity",
                "inputSchema": {
                    "type": "object",
                    "properties": {"service": {"type": "string"}},
                    "required": ["service"],
                },
            }
        ]

    @staticmethod
    def _error(req_id: str | int, code: int, message: str, data: Any = None) -> JsonRpcResponse:
        error: dict[str, Any] = {"code": code, "message": message}
        if data is not None:
            error["data"] = data
        return JsonRpcResponse(jsonrpc="2.0", id=req_id, error=error)

    def handle_message(self, req: JsonRpcRequest) -> JsonRpcResponse:
        meta = (req.params or {}).get("_meta", {})
        version = meta.get("io.modelcontextprotocol/protocolVersion")

        # Required per-request fields: a request without them is malformed (-32602).
        if not isinstance(version, str) or "io.modelcontextprotocol/clientCapabilities" not in meta:
            return self._error(req.id, -32602, "Invalid params: missing required _meta fields")
        if version not in SUPPORTED_VERSIONS:
            return self._error(
                req.id,
                -32022,
                "Unsupported protocol version",
                {"supported": list(SUPPORTED_VERSIONS), "requested": version},
            )

        if req.method == "server/discover":
            return JsonRpcResponse(
                jsonrpc="2.0",
                id=req.id,
                result={
                    "resultType": "complete",
                    "supportedVersions": list(SUPPORTED_VERSIONS),
                    "capabilities": {"tools": {"listChanged": False}},
                    "_meta": {"io.modelcontextprotocol/serverInfo": self.server_info},
                    "instructions": "Query incidents through search_incidents.",
                    **CACHE_HINTS,
                },
            )

        if req.method == "tools/list":
            return JsonRpcResponse(
                jsonrpc="2.0",
                id=req.id,
                result={"resultType": "complete", "tools": self.tools, **CACHE_HINTS},
            )

        if req.method == "tools/call":
            params = req.params or {}
            tool_name = params.get("name", "")
            args = params.get("arguments", {})

            # An unknown tool is a protocol error, not a JSON-RPC method error.
            if not any(tool["name"] == tool_name for tool in self.tools):
                return self._error(req.id, -32602, f"Unknown tool: {tool_name}")

            # A failed tool execution is a successful JSON-RPC result with isError.
            if not isinstance(args.get("service"), str):
                return JsonRpcResponse(
                    jsonrpc="2.0",
                    id=req.id,
                    result={
                        "resultType": "complete",
                        "content": [{"type": "text", "text": "Invalid arguments: service is required"}],
                        "isError": True,
                    },
                )

            payload = json.dumps(
                {
                    "service": args["service"],
                    "activeIncidents": 2,
                    "status": "elevated_error_rates",
                },
                separators=(",", ":"),
            )
            return JsonRpcResponse(
                jsonrpc="2.0",
                id=req.id,
                result={
                    "resultType": "complete",
                    "content": [{"type": "text", "text": payload}],
                    "isError": False,
                },
            )

        return self._error(req.id, -32601, f"Method not found: {req.method}")


class McpClient:
    def __init__(self, server: McpServer, version: str = MCP_VERSION) -> None:
        self.server = server
        self.version = version

    def request(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        msg_id: str | int = 1,
    ) -> JsonRpcResponse:
        supplied = dict(params or {})
        supplied["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": self.version,
            "io.modelcontextprotocol/clientInfo": {"name": "kestrel-agent", "version": "2.0"},
            "io.modelcontextprotocol/clientCapabilities": {},
            **(supplied.get("_meta") or {}),
        }
        req = JsonRpcRequest(jsonrpc="2.0", id=msg_id, method=method, params=supplied)
        return self.server.handle_message(req)


def run_mcp_demo() -> None:
    server = McpServer()
    client = McpClient(server)

    print("=== 1. Discovery (server/discover; no initialize) ===")
    print(f"Discovered: {json.dumps(client.request('server/discover', {}, 1).result, separators=(',', ':'))}")

    print("\n=== 2. Tool Discovery (tools/list) ===")
    print(f"Discovered tools: {json.dumps(client.request('tools/list', {}, 2).result, separators=(',', ':'))}")

    print("\n=== 3. Tool Invocation (tools/call) ===")
    print(
        "Tool result: "
        + json.dumps(
            client.request("tools/call", {"name": "search_incidents", "arguments": {"service": "auth-gateway"}}, 3).result,
            separators=(",", ":"),
        )
    )

    print("\n=== 4. Unknown Tool (protocol error -32602) ===")
    unknown = client.request("tools/call", {"name": "drop_tables", "arguments": {}}, 4)
    unknown_error: dict[str, Any] = unknown.error or {}
    print(f"Error code: {unknown_error.get('code')}")
    print(f"Error message: {unknown_error.get('message')}")

    print("\n=== 5. Tool Execution Error (isError: true) ===")
    exec_error = client.request("tools/call", {"name": "search_incidents", "arguments": {}}, 5)
    exec_result: dict[str, Any] = exec_error.result or {}
    print(f"isError: {str(exec_result.get('isError')).lower()}")

    print("\n=== 6. Unsupported Version (-32022) ===")
    old_client = McpClient(server, "1900-01-01")
    version_error = old_client.request("tools/list", {}, 6)
    version_data: dict[str, Any] = version_error.error or {}
    print(f"Error code: {version_data.get('code')}")
    data_value = cast(dict[str, Any], version_data.get("data") or {})
    supported = cast(list[str], data_value.get("supported") or [])
    print(f"Supported: {json.dumps(supported, separators=(',', ':'))}")


if __name__ == "__main__":
    run_mcp_demo()
