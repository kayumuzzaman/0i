"""Lab 40 Solution: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway."""

import hashlib
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, cast


@dataclass
class McpToolDeclaration:
    name: str
    description: str
    input_schema: dict[str, Any]
    handler: Callable[[dict[str, Any]], str]
    required_scope: str | None = None


@dataclass
class AmbientIncidentEvent:
    source: str
    severity: str
    message: str


class McpAmbientGateway:
    def __init__(self) -> None:
        self._clients: dict[str, dict[str, Any]] = {}
        self._tokens: dict[str, dict[str, Any]] = {}
        self._tools: dict[str, McpToolDeclaration] = {}
        self._ambient_store: dict[str, dict[str, Any]] = {}

    def register_client(
        self, client_id: str, client_secret: str, allowed_scopes: list[str]
    ) -> None:
        sec_hash = hashlib.sha256(client_secret.encode("utf-8")).hexdigest()
        self._clients[client_id] = {
            "secret_hash": sec_hash,
            "allowed_scopes": set(allowed_scopes),
        }

    def issue_token(
        self,
        client_id: str,
        client_secret: str,
        requested_scope: str,
        ttl_seconds: int = 3600,
        now_seconds: int | None = None,
    ) -> str:
        if now_seconds is None:
            now_seconds = int(time.time())

        client = self._clients.get(client_id)
        if not client:
            raise KeyError("Unknown client")

        sec_hash = hashlib.sha256(client_secret.encode("utf-8")).hexdigest()
        if sec_hash != client["secret_hash"]:
            raise ValueError("Invalid credentials")

        scopes = requested_scope.split()
        if not all(s in client["allowed_scopes"] for s in scopes):
            raise PermissionError(f"Unauthorized scope request: {requested_scope}")

        h = hashlib.sha256(
            f"{client_id}:{now_seconds}:{requested_scope}".encode()
        ).hexdigest()[:16]
        token = f"mcp_access_{client_id}_{h}"

        self._tokens[token] = {
            "client_id": client_id,
            "scopes": set(scopes),
            "expires_at": now_seconds + ttl_seconds,
        }
        return token

    def register_tool(self, tool: McpToolDeclaration) -> None:
        self._tools[tool.name] = tool

    def handle_json_rpc(
        self,
        request: dict[str, Any],
        bearer_token: str | None = None,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        if now_seconds is None:
            now_seconds = int(time.time())

        req_id = request.get("id")
        method = request.get("method")

        if method == "tools/list":
            tool_summaries = [
                {
                    "name": t.name,
                    "description": t.description,
                    "inputSchema": t.input_schema,
                }
                for t in self._tools.values()
            ]
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": tool_summaries}}

        if method == "tools/call":
            params = cast(dict[str, Any], request.get("params") or {})
            tool_name = str(params.get("name") or "")
            tool = self._tools.get(tool_name)
            if not tool:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Tool not found: {tool_name}"},
                }

            if tool.required_scope:
                if not bearer_token or bearer_token not in self._tokens:
                    return {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {
                            "code": -32001,
                            "message": "Missing or invalid Bearer token",
                        },
                    }
                token_record = self._tokens[bearer_token]
                if now_seconds >= token_record["expires_at"]:
                    return {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {"code": -32001, "message": "Token expired"},
                    }
                if tool.required_scope not in token_record["scopes"]:
                    return {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {
                            "code": -32003,
                            "message": f"Forbidden: requires scope {tool.required_scope}",
                        },
                    }

            args = cast(dict[str, Any], params.get("arguments") or {})
            output = tool.handler(args)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"content": [{"type": "text", "text": output}]},
            }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Unsupported method: {method}"},
        }

    def transcribe_voice_audio(self, audio_base64: str) -> dict[str, Any]:
        if not audio_base64:
            raise ValueError("Empty audio buffer")
        return {
            "text": "Cluster auth-service P99 latency degraded following canary rollout.",
            "confidence": 0.96,
        }

    def generate_ambient_digest(
        self,
        team_id: str,
        events: list[AmbientIncidentEvent],
        idempotency_key: str,
    ) -> dict[str, Any]:
        if idempotency_key in self._ambient_store:
            cached = self._ambient_store[idempotency_key]
            return {
                "digestId": cached["digestId"],
                "summary": cached["summary"],
                "isCached": True,
            }

        key_hash = hashlib.sha256(idempotency_key.encode()).hexdigest()[:10]
        digest_id = f"digest_{team_id}_{key_hash}"
        critical_count = sum(
            1 for e in events if e.severity in ("HIGH", "CRITICAL")
        )
        summary = (
            f"Team {team_id} Ambient Digest: {len(events)} events processed, "
            f"{critical_count} critical issues noted."
        )

        self._ambient_store[idempotency_key] = {
            "digestId": digest_id,
            "summary": summary,
        }
        return {"digestId": digest_id, "summary": summary, "isCached": False}
