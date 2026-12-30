"""Lab 24: Model Context Protocol (MCP) 2026-07-28 server and client (solution).

Stateless: every request carries its version and capabilities in `_meta`.
This lab uses an in-process message handler; a real deployment binds the same
messages to stdio or Streamable HTTP.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

MCP_VERSION = "2026-07-28"
SUPPORTED_VERSIONS = (MCP_VERSION,)
# How long a client may reuse a list, and whether a shared cache may serve it to others.
CACHE_HINTS = {"ttlMs": 300_000, "cacheScope": "public"}


@dataclass
class McpRequest:
    jsonrpc: str
    id: str | int
    method: str
    params: dict[str, Any] | None = None


@dataclass
class McpResponse:
    jsonrpc: str
    id: str | int
    result: Any | None = None
    error: dict[str, Any] | None = None


class KestrelMcpServer:
    def __init__(self) -> None:
        self.server_info = {"name": "kestrel-mcp-server", "version": "1.0.0"}
        self.tools: list[dict[str, Any]] = [
            {
                "name": "kestrel_get_incident",
                "description": "Lookup Kestrel incident details by ID",
                "inputSchema": {
                    "type": "object",
                    "properties": {"incident_id": {"type": "string"}},
                    "required": ["incident_id"],
                },
            },
            {
                "name": "kestrel_escalate_incident",
                "description": "Escalate incident priority to P1",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "incident_id": {"type": "string"},
                        "reason": {"type": "string"},
                    },
                    "required": ["incident_id", "reason"],
                },
            },
        ]

    @staticmethod
    def _error(req_id: str | int, code: int, message: str, data: Any = None) -> McpResponse:
        error: dict[str, Any] = {"code": code, "message": message}
        if data is not None:
            error["data"] = data
        return McpResponse(jsonrpc="2.0", id=req_id, error=error)

    def handle_request(self, req: McpRequest) -> McpResponse:
        meta = (req.params or {}).get("_meta", {})
        version = meta.get("io.modelcontextprotocol/protocolVersion")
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
            return McpResponse(
                jsonrpc="2.0",
                id=req.id,
                result={
                    "resultType": "complete",
                    "supportedVersions": list(SUPPORTED_VERSIONS),
                    "capabilities": {"tools": {}},
                    "_meta": {"io.modelcontextprotocol/serverInfo": self.server_info},
                    **CACHE_HINTS,
                },
            )

        if req.method == "tools/list":
            return McpResponse(
                jsonrpc="2.0",
                id=req.id,
                result={"resultType": "complete", "tools": self.tools, **CACHE_HINTS},
            )

        if req.method == "tools/call":
            params = req.params or {}
            name = params.get("name", "")
            args = params.get("arguments", {})

            tool = next((t for t in self.tools if t["name"] == name), None)
            if tool is None:
                return self._error(req.id, -32602, f"Unknown tool: {name}")

            required = tool["inputSchema"]["required"]
            missing = next((key for key in required if not isinstance(args.get(key), str) or not args[key]), None)
            if missing:
                return McpResponse(
                    jsonrpc="2.0",
                    id=req.id,
                    result={
                        "resultType": "complete",
                        "content": [{"type": "text", "text": f"Invalid arguments: {missing} is required"}],
                        "isError": True,
                    },
                )

            if name == "kestrel_get_incident":
                payload = {
                    "id": args["incident_id"],
                    "title": "High API error rate on auth service",
                    "severity": "P2",
                    "status": "investigating",
                }
            else:
                payload = {
                    "id": args["incident_id"],
                    "severity": "P1",
                    "status": "escalated",
                    "escalationReason": args["reason"],
                    "oncallNotified": True,
                }
            return McpResponse(
                jsonrpc="2.0",
                id=req.id,
                result={
                    "resultType": "complete",
                    "content": [{"type": "text", "text": json.dumps(payload, separators=(",", ":"))}],
                    "isError": False,
                },
            )

        return self._error(req.id, -32601, f"Method not found: {req.method}")


class KestrelMcpClient:
    def __init__(self, server: KestrelMcpServer, version: str = MCP_VERSION) -> None:
        self.server = server
        self.version = version
        self._message_id = 1

    def send_request(self, method: str, params: dict[str, Any] | None = None) -> McpResponse:
        supplied = dict(params or {})
        supplied["_meta"] = {
            "io.modelcontextprotocol/protocolVersion": self.version,
            "io.modelcontextprotocol/clientInfo": {"name": "kestrel-tests", "version": "1.0.0"},
            "io.modelcontextprotocol/clientCapabilities": {},
            **(supplied.get("_meta") or {}),
        }
        req = McpRequest(
            jsonrpc="2.0",
            id=self._message_id,
            method=method,
            params=supplied,
        )
        self._message_id += 1
        return self.server.handle_request(req)
