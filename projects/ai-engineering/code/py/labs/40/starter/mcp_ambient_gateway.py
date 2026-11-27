"""Lab 40 Starter: Model Context Protocol (MCP) Server with OAuth & Ambient Gateway.

Complete the TODO sections to pass all checkpoints.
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
        # TODO: Validate secret and issue scoped Bearer token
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
        # TODO: Handle tools/list and tools/call with scope checks
        return {
            "jsonrpc": "2.0",
            "id": 0,
            "error": {"code": -32601, "message": "Not implemented"},
        }

    def transcribe_voice_audio(self, audio_base64: str) -> dict[str, Any]:
        # TODO: Transcribe voice audio
        return {"text": "", "confidence": 0.0}

    def generate_ambient_digest(
        self,
        team_id: str,
        events: list[AmbientIncidentEvent],
        idempotency_key: str,
    ) -> dict[str, Any]:
        # TODO: Generate ambient digest with idempotency
        return {"digestId": "", "summary": "", "isCached": False}
