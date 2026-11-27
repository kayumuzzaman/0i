"""Exercise 40.2 Starter: JSON-RPC MCP Protocol Tool Dispatcher."""

from collections.abc import Callable
from typing import Any


class McpDispatcher:
    def register(
        self,
        name: str,
        description: str,
        handler: Callable[[dict[str, Any]], str],
    ) -> None:
        # TODO: Register tool route
        pass

    def dispatch(self, request: dict[str, Any]) -> dict[str, Any]:
        # TODO: Handle JSON-RPC 2.0 protocol dispatching
        return {
            "jsonrpc": "2.0",
            "id": None,
            "error": {"code": -32600, "message": "Not implemented"},
        }
