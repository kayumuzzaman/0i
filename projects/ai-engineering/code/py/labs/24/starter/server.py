"""Lab 24: MCP 2026-07-28 server and client (starter).

Fill in: `_meta` validation, `server/discover`, `tools/list`, `tools/call`,
`resultType`, `isError`, and the -32602 / -32022 / -32601 error codes. The results of
`server/discover` and `tools/list` also carry the caching hints `ttlMs` (milliseconds,
0 or more) and `cacheScope` ("public" or "private").
There is no `initialize` handshake in this revision.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

MCP_VERSION = "2026-07-28"
SUPPORTED_VERSIONS = (MCP_VERSION,)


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
    def handle_request(self, req: McpRequest) -> McpResponse:
        # TODO: validate _meta, implement server/discover, tools/list, tools/call.
        return McpResponse(
            jsonrpc="2.0",
            id=req.id,
            error={"code": -32601, "message": f"Method not found: {req.method}"},
        )


class KestrelMcpClient:
    def __init__(self, server: KestrelMcpServer, version: str = MCP_VERSION) -> None:
        self.server = server
        self.version = version

    def send_request(self, method: str, params: dict[str, Any] | None = None) -> McpResponse:
        # TODO: attach _meta with protocolVersion, clientInfo and clientCapabilities.
        return McpResponse(
            jsonrpc="2.0",
            id=1,
            error={"code": -32600, "message": "Not implemented"},
        )
