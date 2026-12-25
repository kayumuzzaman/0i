"""Lab 40 Starter: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway.

Complete the TODO sections to pass all checkpoints.

handle_json_rpc answers with an HTTP status, as MCP does. It returns a dict with
"status" and either "wwwAuthenticate" (401, 403) or "body" (the JSON-RPC message):
  no token, unknown token, expired token   401 and wwwAuthenticate
  malformed envelope                       400, error -32600
  unknown method                           404, error -32601
  unknown tool                             200, error -32602
  token without the scope of the tool      403 and wwwAuthenticate with
                                           error="insufficient_scope" and scope
  tool that raises                         200, a result with isError True
  everything else                          200, a result
Every result carries resultType "complete"; tools/list also ttlMs and
cacheScope. The check of params._meta is the subject of Lab 24.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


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
    def register_client(
        self, client_id: str, client_secret: str, allowed_scopes: list[str]
    ) -> None:
        # TODO: Register client credentials
        pass

    def issue_token(
        self,
        client_id: str,
        client_secret: str,
        requested_scope: str,
        ttl_seconds: int = 3600,
        now_seconds: int | None = None,
    ) -> str:
        # TODO: Raise ValueError("Invalid credentials") for a wrong secret and
        # PermissionError("Unauthorized scope ...") for a scope the client may not have.
        # Then issue a token made of 32 random bytes (secrets.token_urlsafe) and store
        # only its SHA-256 hash.
        return ""

    def register_tool(self, tool: McpToolDeclaration) -> None:
        # TODO: Register tool
        pass

    def handle_json_rpc(
        self,
        request: dict[str, Any],
        bearer_token: str | None = None,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        # TODO: Check the token, then handle tools/list and tools/call
        return {
            "status": 400,
            "body": {
                "jsonrpc": "2.0",
                "id": 0,
                "error": {"code": -32600, "message": "Not implemented"},
            },
        }

    def transcribe_voice_audio(self, audio_base64: str) -> dict[str, Any]:
        # TODO: A stand-in for a speech model. Raise ValueError on an empty payload; for
        # any other return the text "Cluster auth-service P99 latency degraded following
        # canary rollout." with a confidence of 0.96.
        return {"text": "", "confidence": 0.0}

    def generate_ambient_digest(
        self,
        team_id: str,
        events: list[AmbientIncidentEvent],
        idempotency_key: str,
    ) -> dict[str, Any]:
        # TODO: Summarise as "Team <id> Ambient Digest: <n> events processed, <m> critical
        # issues noted.", where HIGH and CRITICAL count as critical. A second call with the
        # same team and key returns the stored digest with isCached True.
        return {"digestId": "", "summary": "", "isCached": False}
