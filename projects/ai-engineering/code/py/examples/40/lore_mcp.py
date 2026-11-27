"""Chapter 40 Example: Lore Model Context Protocol (MCP), OAuth & Ambient Services.

Demonstrates MCP JSON-RPC protocol, OAuth scoped tokens, and ambient scheduled digests.
"""

from collections.abc import Callable
from typing import Any, cast


class McpTool:
    def __init__(
        self,
        name: str,
        description: str,
        required_scope: str,
        execute: Callable[[dict[str, Any]], str],
    ) -> None:
        self.name = name
        self.description = description
        self.required_scope = required_scope
        self.execute = execute


class LoreMcpService:
    def __init__(self) -> None:
        self._tools: dict[str, McpTool] = {}
        self._active_tokens: dict[str, dict[str, Any]] = {}

    def register_tool(self, tool: McpTool) -> None:
        self._tools[tool.name] = tool

    def issue_token(self, client_id: str, scopes: list[str]) -> str:
        token = f"mcp_tok_{client_id}_1700000000"
        self._active_tokens[token] = {"clientId": client_id, "scopes": scopes}
        return token

    def handle_json_rpc(
        self,
        request: dict[str, Any],
        bearer_token: str | None = None,
    ) -> dict[str, Any]:
        req_id = request.get("id")
        method = request.get("method")

        if method == "tools/list":
            tool_list = [
                {
                    "name": t.name,
                    "description": t.description,
                    "requiredScope": t.required_scope,
                }
                for t in self._tools.values()
            ]
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": tool_list}}

        if method == "tools/call":
            params = cast(dict[str, Any], request.get("params") or {})
            tool_name = str(params.get("name") or "")
            tool = self._tools.get(tool_name)
            if not tool:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": "Tool not found"},
                }

            if not bearer_token or bearer_token not in self._active_tokens:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32001, "message": "Unauthorized"},
                }

            token_record = self._active_tokens[bearer_token]
            if tool.required_scope not in token_record["scopes"]:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {
                        "code": -32003,
                        "message": f"Forbidden: lacks scope {tool.required_scope}",
                    },
                }

            tool_args = cast(dict[str, Any], params.get("arguments") or {})
            output = tool.execute(tool_args)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"content": [{"type": "text", "text": output}]},
            }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": "Method not supported"},
        }

    def trigger_ambient_digest(
        self, team_id: str, event_count: int, idempotency_key: str
    ) -> dict[str, Any]:
        return {
            "digestId": f"digest_{team_id}_20261123",
            "summary": f"Daily Digest for Team {team_id}: Processed {event_count} telemetry signals. 0 critical anomalies.",
            "status": "DRAFT_READY",
        }


def run_demo() -> None:
    service = LoreMcpService()

    service.register_tool(
        McpTool(
            name="read_runbook",
            description="Fetch operational runbook procedures",
            required_scope="tools:read",
            execute=lambda args: f"Runbook content for '{args.get('service')}' found: step 1, verify pods.",
        )
    )

    service.register_tool(
        McpTool(
            name="cordon_node",
            description="Cordon Kubernetes worker node",
            required_scope="tools:admin",
            execute=lambda args: f"Node '{args.get('node')}' cordoned successfully.",
        )
    )

    print("=== Lore Chapter 40: MCP Server, OAuth & Ambient Jobs ===")

    # Step 1: Issue token
    token = service.issue_token("client-cursor-ide", ["tools:read"])
    print("[1] Issued Scoped OAuth Token for 'client-cursor-ide'")
    print("    Granted Scopes: [tools:read]\n")

    # Step 2: Query tools/list
    print("[2] MCP JSON-RPC 'tools/list' Request:")
    list_res = service.handle_json_rpc(
        {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, token
    )
    tools = list_res["result"]["tools"]
    for t in tools:
        print(f"    - Tool: {t['name']} (Scope: {t['requiredScope']})")
    print()

    # Step 3: Call authorized tool
    print("[3] MCP JSON-RPC 'tools/call' for 'read_runbook' (Authorized):")
    call_res = service.handle_json_rpc(
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "read_runbook", "arguments": {"service": "kafka"}},
        },
        token,
    )
    text_output = call_res["result"]["content"][0]["text"]
    print(f"    Result: {text_output}\n")

    # Step 4: Call unauthorized tool
    print("[4] MCP JSON-RPC 'tools/call' for 'cordon_node' (Unauthorized):")
    unauth_res = service.handle_json_rpc(
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "cordon_node", "arguments": {"node": "worker-04"}},
        },
        token,
    )
    err = unauth_res.get("error", {})
    print(f"    Error Code: {err.get('code')}, Message: '{err.get('message')}'\n")

    # Step 5: Ambient Scheduled Digest
    print("[5] Cloud Scheduler Ambient Digest Trigger:")
    digest = service.trigger_ambient_digest("platform", 42, "key_sched_20261123")
    print(f"    Digest ID: {digest['digestId']}")
    print(f"    Summary: {digest['summary']}")
    print(f"    Status: {digest['status']}\n")

    print("Status: Protocol roundtrip and ambient job completed.")


if __name__ == "__main__":
    run_demo()
