"""Exercise 24.1: MCP JSON-RPC 2.0 Error Handler (Warm-up).

Check a request to a server that speaks only MCP revision 2026-07-28, in this order:
1. -32600: `jsonrpc` is not "2.0", `id` is missing or None, or `method` is not a
   non-empty string.
2. -32601: the method is not in METHODS. `initialize` belongs to older revisions. Its
   error also has `data={"supported": [PROTOCOL_VERSION]}`, because an old client has no
   other way to learn the version.
3. -32602: `params` is not a dict, or `params["_meta"]` does not have the version (a
   string) and the client capabilities (a dict). The keys are below.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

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
        # TODO: implement validation
        return None
