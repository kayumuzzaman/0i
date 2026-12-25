"""Exercise 40.2 Starter: JSON-RPC MCP Protocol Tool Dispatcher.

Answer with {"status": HTTP status, "body": JSON-RPC message}:
  malformed envelope   400, error -32600
  unknown method       404, error -32601
  unknown tool         200, error -32602
  tool that raises     200, a result with isError True and the reason as text
  everything else      200, a result

Every result carries resultType "complete". A tools/list result also carries
ttlMs and cacheScope ("public" or "private"), and each tool its inputSchema.
"""

from collections.abc import Callable
from typing import Any


class McpDispatcher:
    def register(
        self,
        name: str,
        description: str,
        input_schema: dict[str, Any],
        handler: Callable[[dict[str, Any]], str],
    ) -> None:
        # TODO: Register tool route
        pass

    def dispatch(self, request: dict[str, Any]) -> dict[str, Any]:
        # TODO: Handle JSON-RPC 2.0 protocol dispatching
        return {
            "status": 400,
            "body": {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32600, "message": "Not implemented"},
            },
        }
