"""Exercise 40.2 Solution: JSON-RPC MCP Protocol Tool Dispatcher.

The dispatcher answers with an HTTP status and a JSON-RPC body, because MCP
over HTTP uses both. The check of params._meta is the subject of Lab 24.
"""

from collections.abc import Callable
from typing import Any, cast


class McpDispatcher:
    def __init__(self) -> None:
        self._routes: dict[str, dict[str, Any]] = {}

    def register(
        self,
        name: str,
        description: str,
        input_schema: dict[str, Any],
        handler: Callable[[dict[str, Any]], str],
    ) -> None:
        self._routes[name] = {
            "name": name,
            "description": description,
            "inputSchema": input_schema,
            "handler": handler,
        }

    def dispatch(self, request: dict[str, Any]) -> dict[str, Any]:
        req_id = request.get("id")
        method = request.get("method")

        def ok(result: dict[str, Any]) -> dict[str, Any]:
            return {
                "status": 200,
                "body": {"jsonrpc": "2.0", "id": req_id, "result": result},
            }

        def fail(status: int, code: int, message: str) -> dict[str, Any]:
            error = {"code": code, "message": message}
            return {
                "status": status,
                "body": {"jsonrpc": "2.0", "id": req_id, "error": error},
            }

        if request.get("jsonrpc") != "2.0" or not isinstance(method, str):
            return fail(400, -32600, "Invalid JSON-RPC request")

        if method == "tools/list":
            tools = [
                {key: route[key] for key in ("name", "description", "inputSchema")}
                for route in self._routes.values()
            ]
            return ok(
                {
                    "resultType": "complete",
                    "tools": tools,
                    "ttlMs": 300_000,
                    "cacheScope": "private",
                }
            )

        if method == "tools/call":
            params = cast(dict[str, Any], request.get("params") or {})
            tool_name = str(params.get("name") or "")
            route = self._routes.get(tool_name)
            # The method exists; the tool name in its params is wrong.
            if not route:
                return fail(200, -32602, f"Unknown tool: {tool_name}")

            try:
                text = route["handler"](params.get("arguments") or {})
                return ok(
                    {
                        "resultType": "complete",
                        "content": [{"type": "text", "text": text}],
                        "isError": False,
                    }
                )
            except Exception as error:  # noqa: BLE001
                # The call reached the tool, so the model gets a result it can act on.
                return ok(
                    {
                        "resultType": "complete",
                        "content": [{"type": "text", "text": f"Tool failed: {error}"}],
                        "isError": True,
                    }
                )

        return fail(404, -32601, f"Method not found: {method}")
