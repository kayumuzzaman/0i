"""Chapter 40 Example: Lore Model Context Protocol (MCP), OAuth & Ambient Services.

Demonstrates MCP JSON-RPC protocol, OAuth scoped tokens, and ambient scheduled digests.

Follows MCP revision 2026-07-28 in process. Left out: server/discover (Chapter 24)
and the comparison of the body with the MCP headers (capstone v3).
"""

import hashlib
import json
import secrets
from collections.abc import Callable
from typing import Any, cast

MCP_VERSION = "2026-07-28"
VERSION_KEY = "io.modelcontextprotocol/protocolVersion"
CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities"


class McpTool:
    def __init__(
        self,
        name: str,
        description: str,
        input_schema: dict[str, Any],
        required_scope: str,
        execute: Callable[[dict[str, Any]], str],
    ) -> None:
        self.name = name
        self.description = description
        self.input_schema = input_schema
        self.required_scope = required_scope
        self.execute = execute


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


RESOURCE_METADATA = "https://lore.example/.well-known/oauth-protected-resource"


class LoreMcpService:
    def __init__(self) -> None:
        self._tools: dict[str, McpTool] = {}
        self._digests: dict[str, dict[str, Any]] = {}
        # Keyed by the SHA-256 of the token: a leaked store holds no usable token.
        self._active_tokens: dict[str, dict[str, Any]] = {}

    def register_tool(self, tool: McpTool) -> None:
        self._tools[tool.name] = tool

    def issue_token(self, client_id: str, scopes: list[str]) -> str:
        # 32 random bytes: nobody can guess the token from the client id or the time.
        token = f"mcp_tok_{secrets.token_urlsafe(32)}"
        self._active_tokens[_sha256(token)] = {"clientId": client_id, "scopes": scopes}
        return token

    def handle_json_rpc(
        self,
        request: dict[str, Any],
        bearer_token: str | None = None,
    ) -> dict[str, Any]:
        # Authorisation failures are HTTP statuses with a WWW-Authenticate
        # challenge, not JSON-RPC errors.
        token_record = (
            self._active_tokens.get(_sha256(bearer_token)) if bearer_token else None
        )
        if not token_record:
            return {
                "status": 401,
                "wwwAuthenticate": f'Bearer resource_metadata="{RESOURCE_METADATA}"',
            }
        req_id = request.get("id")
        method = request.get("method")
        params = cast(dict[str, Any], request.get("params") or {})

        def reply(**result: Any) -> dict[str, Any]:
            body = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"resultType": "complete", **result},
            }
            return {"status": 200, "body": body}

        def fail(status: int, **error: Any) -> dict[str, Any]:
            return {
                "status": status,
                "body": {"jsonrpc": "2.0", "id": req_id, "error": error},
            }

        # No handshake: every request states its version and its capabilities.
        meta = cast(dict[str, Any], params.get("_meta") or {})
        version = meta.get(VERSION_KEY)
        if not isinstance(version, str) or CAPABILITIES_KEY not in meta:
            return fail(400, code=-32602, message="Missing _meta fields")
        if version != MCP_VERSION:
            return fail(
                400,
                code=-32022,
                message="Unsupported protocol version",
                data={"supported": [MCP_VERSION], "requested": version},
            )

        if method == "tools/list":
            tool_list = [
                {
                    "name": t.name,
                    "description": t.description,
                    "inputSchema": t.input_schema,
                }
                for t in self._tools.values()
            ]
            # Clients may cache the list for five minutes, but not share it between tokens.
            return reply(tools=tool_list, ttlMs=300_000, cacheScope="private")

        if method == "tools/call":
            tool_name = str(params.get("name") or "")
            tool = self._tools.get(tool_name)
            if not tool:
                # MCP reports an unknown tool as invalid params.
                return fail(200, code=-32602, message=f"Unknown tool: {tool_name}")

            if tool.required_scope not in token_record["scopes"]:
                return {
                    "status": 403,
                    "wwwAuthenticate": (
                        f'Bearer error="insufficient_scope", scope="{tool.required_scope}"'
                    ),
                }

            tool_args = cast(dict[str, Any], params.get("arguments") or {})
            try:
                text = tool.execute(tool_args)
                return reply(content=[{"type": "text", "text": text}], isError=False)
            except Exception as error:  # noqa: BLE001
                # The tool ran and failed: a result the model can act on, not an error.
                text = f"Tool failed: {error}"
                return reply(content=[{"type": "text", "text": text}], isError=True)

        return fail(404, code=-32601, message=f"Method not found: {method}")

    def trigger_ambient_digest(
        self, team_id: str, event_count: int, idempotency_key: str
    ) -> dict[str, Any]:
        """A retry of the same scheduled run repeats its key and gets the stored digest."""
        # Every team may use the same key for the same hour, so the team is part of it.
        lookup = json.dumps([team_id, idempotency_key], separators=(",", ":"))
        if lookup in self._digests:
            return self._digests[lookup]
        digest = {
            "digestId": f"digest_{team_id}_{_sha256(lookup)[:8]}",
            "summary": f"Weekly Digest for Team {team_id}: Processed {event_count} telemetry signals. 0 critical anomalies.",
            "status": "DRAFT_READY",
        }
        self._digests[lookup] = digest
        return digest


def mcp_request(
    req_id: int, method: str, params: dict[str, Any] | None = None
) -> dict[str, Any]:
    """A request as a client sends it: the protocol fields travel in params._meta."""
    meta: dict[str, Any] = {VERSION_KEY: MCP_VERSION, CAPABILITIES_KEY: {}}
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "method": method,
        "params": {**(params or {}), "_meta": meta},
    }


def run_demo() -> None:
    service = LoreMcpService()

    service.register_tool(
        McpTool(
            name="read_runbook",
            description="Fetch operational runbook procedures",
            input_schema={
                "type": "object",
                "properties": {"service": {"type": "string"}},
                "required": ["service"],
            },
            required_scope="tools:read",
            execute=lambda args: f"Runbook content for '{args.get('service')}' found: step 1, verify pods.",
        )
    )

    service.register_tool(
        McpTool(
            name="cordon_node",
            description="Cordon Kubernetes worker node",
            input_schema={
                "type": "object",
                "properties": {"node": {"type": "string"}},
                "required": ["node"],
            },
            required_scope="tools:admin",
            execute=lambda args: f"Node '{args.get('node')}' cordoned successfully.",
        )
    )

    print("=== Lore Chapter 40: MCP Server, OAuth & Ambient Jobs ===")

    # Step 1: Issue token
    token = service.issue_token("client-cursor-ide", ["tools:read"])
    print("[1] Issued Scoped OAuth Token for 'client-cursor-ide'")
    print(f"    Token: {token[: len('mcp_tok_')]}[random]")
    print("    Granted Scopes: [tools:read]\n")

    # Step 2: Query tools/list
    print("[2] MCP JSON-RPC 'tools/list' Request:")
    list_res = service.handle_json_rpc(mcp_request(1, "tools/list"), token)
    tool_list = list_res["body"]["result"]
    for t in tool_list["tools"]:
        arguments = ", ".join(t["inputSchema"]["required"])
        print(f"    - Tool: {t['name']} (Arguments: {arguments})")
    print(
        f"    Cache: ttlMs={tool_list['ttlMs']}, cacheScope={tool_list['cacheScope']}\n"
    )

    # Step 3: Call authorized tool
    print("[3] MCP JSON-RPC 'tools/call' for 'read_runbook' (Authorized):")
    call_res = service.handle_json_rpc(
        mcp_request(
            2,
            "tools/call",
            {"name": "read_runbook", "arguments": {"service": "kafka"}},
        ),
        token,
    )
    text_output = call_res["body"]["result"]["content"][0]["text"]
    print(f"    Result: {text_output}\n")

    # Step 4: Call unauthorized tool
    print("[4] MCP JSON-RPC 'tools/call' for 'cordon_node' (Unauthorized):")
    unauth_res = service.handle_json_rpc(
        mcp_request(
            3,
            "tools/call",
            {"name": "cordon_node", "arguments": {"node": "worker-04"}},
        ),
        token,
    )
    print(
        f"    HTTP {unauth_res['status']}, WWW-Authenticate: {unauth_res['wwwAuthenticate']}\n"
    )

    # Step 5: Call a method that the server does not have
    print("[5] MCP JSON-RPC 'tools/delete' (Unknown Method):")
    unknown_res = service.handle_json_rpc(mcp_request(4, "tools/delete"), token)
    unknown_error = unknown_res["body"]["error"]
    print(
        f"    HTTP {unknown_res['status']}, error {unknown_error['code']}: {unknown_error['message']}\n"
    )

    # Step 6: Ambient Scheduled Digest
    print("[6] Cloud Scheduler Ambient Digest Trigger:")
    run = "weekly-digest:2026-11-23T08:00Z"
    digest = service.trigger_ambient_digest("platform", 42, run)
    retry = service.trigger_ambient_digest("platform", 42, run)
    print(f"    Digest ID: {digest['digestId']}")
    print(f"    Summary: {digest['summary']}")
    print(f"    Status: {digest['status']}")
    print(f"    Retry returns the same digest: {str(retry is digest).lower()}\n")

    print("Status: Protocol roundtrip and ambient job completed.")


if __name__ == "__main__":
    run_demo()
