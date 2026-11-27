"""Exercise 40.2 Solution: JSON-RPC MCP Protocol Tool Dispatcher."""

from collections.abc import Callable
from typing import Any, cast


class McpDispatcher:
    def __init__(self) -> None:
        self._routes: dict[str, dict[str, Any]] = {}

    def register(
        self,
        name: str,
        description: str,
        handler: Callable[[dict[str, Any]], str],
    ) -> None:
        self._routes[name] = {
            "name": name,
            "description": description,
            "handler": handler,
        }

    def dispatch(self, request: dict[str, Any]) -> dict[str, Any]:
        req_id = request.get("id")

        if request.get("jsonrpc") != "2.0" or not isinstance(
            request.get("method"), str
        ):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32600, "message": "Invalid JSON-RPC request"},
            }

        method = request["method"]

        if method == "tools/list":
            tools_list = [
                {"name": r["name"], "description": r["description"]}
                for r in self._routes.values()
            ]
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": tools_list}}

        if method == "tools/call":
            params = cast(dict[str, Any], request.get("params") or {})
            tool_name = str(params.get("name") or "")
            route = self._routes.get(tool_name)

            if not route:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Tool not found: {tool_name}"},
                }

            try:
                args = cast(dict[str, Any], params.get("arguments") or {})
                text = route["handler"](args)
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {"content": [{"type": "text", "text": text}]},
                }
            except Exception as e:  # noqa: BLE001
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32000, "message": str(e)},
                }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": "Method not found"},
        }
