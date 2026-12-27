"""Lab 40 Solution: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway."""

import hashlib
import json
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, cast

from shared.live import chat_text, live_provider

CHALLENGE = (
    'resource_metadata="https://lore.example/.well-known/oauth-protected-resource"'
)


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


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
        # Keyed by the SHA-256 of the token: a leaked store holds no usable token.
        self._tokens: dict[str, dict[str, Any]] = {}
        self._tools: dict[str, McpToolDeclaration] = {}
        self._ambient_store: dict[str, dict[str, Any]] = {}

    def register_client(
        self, client_id: str, client_secret: str, allowed_scopes: list[str]
    ) -> None:
        self._clients[client_id] = {
            "secret_hash": _sha256(client_secret),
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

        if _sha256(client_secret) != client["secret_hash"]:
            raise ValueError("Invalid credentials")

        scopes = requested_scope.split()
        if not all(s in client["allowed_scopes"] for s in scopes):
            raise PermissionError(f"Unauthorized scope request: {requested_scope}")

        # 32 random bytes. A hash of the client id and the time can be guessed.
        token = f"mcp_access_{secrets.token_urlsafe(32)}"
        self._tokens[_sha256(token)] = {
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

        # The transport checks the token before anyone reads the message.
        if not bearer_token:
            return {"status": 401, "wwwAuthenticate": f"Bearer {CHALLENGE}"}
        record = self._tokens.get(_sha256(bearer_token))
        if not record or now_seconds >= record["expires_at"]:
            return {
                "status": 401,
                "wwwAuthenticate": f'Bearer error="invalid_token", {CHALLENGE}',
            }

        req_id = request.get("id")
        method = request.get("method")

        def ok(**result: Any) -> dict[str, Any]:
            body = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"resultType": "complete", **result},
            }
            return {"status": 200, "body": body}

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
                {
                    "name": t.name,
                    "description": t.description,
                    "inputSchema": t.input_schema,
                }
                for t in self._tools.values()
            ]
            return ok(tools=tools, ttlMs=300_000, cacheScope="private")

        if method == "tools/call":
            params = cast(dict[str, Any], request.get("params") or {})
            tool_name = str(params.get("name") or "")
            tool = self._tools.get(tool_name)
            if not tool:
                return fail(200, -32602, f"Unknown tool: {tool_name}")

            if tool.required_scope and tool.required_scope not in record["scopes"]:
                return {
                    "status": 403,
                    "wwwAuthenticate": (
                        f'Bearer error="insufficient_scope", '
                        f'scope="{tool.required_scope}", {CHALLENGE}'
                    ),
                }

            args = cast(dict[str, Any], params.get("arguments") or {})
            try:
                text = tool.handler(args)
                return ok(content=[{"type": "text", "text": text}], isError=False)
            except Exception as error:  # noqa: BLE001
                # The tool ran and failed: a result the model can act on, not an error.
                text = f"Tool failed: {error}"
                return ok(content=[{"type": "text", "text": text}], isError=True)

        return fail(404, -32601, f"Method not found: {method}")

    def transcribe_voice_audio(self, audio_base64: str) -> dict[str, Any]:
        # A stand-in for a speech model: any audio gives the same recorded sentence.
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
        # Every team may use the same key for the same hour, so the team is part of it.
        lookup = json.dumps([team_id, idempotency_key], separators=(",", ":"))
        if lookup in self._ambient_store:
            cached = self._ambient_store[lookup]
            return {
                "digestId": cached["digestId"],
                "summary": cached["summary"],
                "isCached": True,
            }

        key_hash = _sha256(lookup)[:10]
        digest_id = f"digest_{team_id}_{key_hash}"
        critical_count = sum(
            1 for e in events if e.severity in ("HIGH", "CRITICAL")
        )
        summary = (
            f"Team {team_id} Ambient Digest: {len(events)} events processed, "
            f"{critical_count} critical issues noted."
        )
        live = live_provider()
        if live is not None:
            # LIVE=1: a local model writes the digest (shared.live). The key,
            # the cache and the counts above stay the lab's own.
            listed = "\n".join(json.dumps(vars(e), default=str) for e in events)
            summary = chat_text(
                live,
                listed,
                f"Write a three-sentence digest of these incident events for team {team_id}. "
                f"{critical_count} of them are HIGH or CRITICAL.",
            )

        self._ambient_store[lookup] = {
            "digestId": digest_id,
            "summary": summary,
        }
        return {"digestId": digest_id, "summary": summary, "isCached": False}
