# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth tokens."""

from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(2)

LoreAuthManager = _P.LoreAuthManager
LoreStreamingChat = _P.LoreStreamingChat
UserSession = _P.UserSession
ProviderRequest = _P.ProviderRequest
ProviderResponse = _P.ProviderResponse
RecordedProvider = _P.RecordedProvider
ProviderFixtureMissingError = _P.ProviderFixtureMissingError
AccessDeniedError = _P.AccessDeniedError
JSONResponseError = _P.JSONResponseError
ChatContextInput = _P.ChatContextInput
ChatContext = _P.ChatContext
PreparedAnswer = _P.PreparedAnswer
LoreService = _P.LoreService
LoreKnowledgeRetriever = _P.LoreKnowledgeRetriever
KnowledgeDocument = _P.KnowledgeDocument
RetrievalResult = _P.RetrievalResult
GroundedCitation = _P.GroundedCitation
GroundedAnswer = _P.GroundedAnswer
AgentTool = _P.AgentTool
AgentStep = _P.AgentStep
AgentPlan = _P.AgentPlan
AgentTurn = _P.AgentTurn
LoreAgentRuntime = _P.LoreAgentRuntime
BASE_CAPABILITIES = _P.BASE_CAPABILITIES
BASE_SCOPES = _P.BASE_SCOPES
ACCESS = _P.ACCESS
provider_key = _P.provider_key
require_scope = _P.require_scope
retriever_of = _P.retriever_of
start_server = _P.start_server
agent_plan_request = _P.agent_plan_request
agent_of = _P.agent_of
_deny = _P._deny

VERSION = "v3"
V3_CAPABILITIES = ["mcp.streamable-http", "mcp.scoped-oauth"]
MCP_PROTOCOL_VERSION = "2026-07-28"
META_KEY = "io.modelcontextprotocol/protocolVersion"


@dataclass
class McpClientRecord:
    client_id: str
    secret_hash: str
    allowed_scopes: list[str]
    tenant_id: str
    access_groups: list[str]


@dataclass
class McpTokenRecord:
    token: str
    client_id: str
    scopes: list[str]
    tenant_id: str
    access_groups: list[str]
    expires_at: int


class McpOAuthService:
    def __init__(self, clock: Callable[[], int] | None = None) -> None:
        self.clock = clock or (lambda: int(__import__("time").time()))
        self.clients: dict[str, McpClientRecord] = {}
        self.tokens: dict[str, McpTokenRecord] = {}

    def _hash(self, secret: str) -> str:
        return hashlib.sha256(secret.encode("utf-8")).hexdigest()

    def register_client(
        self,
        client_id: str,
        client_secret: str,
        allowed_scopes: list[str],
        tenant_id: str = "",
        access_groups: list[str] | None = None,
    ) -> None:
        self.clients[client_id] = McpClientRecord(
            client_id,
            self._hash(client_secret),
            list(allowed_scopes),
            tenant_id,
            list(access_groups or []),
        )

    def issue_token(
        self,
        client_id: str,
        client_secret: str,
        scope: str,
        ttl_seconds: int = 3600,
        now_seconds: int | None = None,
    ) -> dict[str, Any]:
        now = self.clock() if now_seconds is None else now_seconds
        client = self.clients.get(client_id)
        if not client or self._hash(client_secret) != client.secret_hash:
            raise ValueError("Invalid client credentials")
        requested = [s for s in scope.split() if s]
        if not all(s in client.allowed_scopes for s in requested):
            raise ValueError(f"Requested scopes not permitted: {scope}")
        token = f"mcp_{client_id}_{hashlib.sha256(f'{client_id}:{now}:{scope}:{len(self.tokens)}'.encode()).hexdigest()[:24]}"
        self.tokens[token] = McpTokenRecord(
            token,
            client_id,
            requested,
            client.tenant_id,
            list(client.access_groups),
            now + ttl_seconds,
        )
        return {"accessToken": token, "tokenType": "Bearer", "expiresIn": ttl_seconds}

    def verify_token(
        self,
        token: str,
        required_scope: str | None = None,
        now_seconds: int | None = None,
    ) -> McpTokenRecord | None:
        now = self.clock() if now_seconds is None else now_seconds
        record = self.tokens.get(token)
        if not record or now >= record.expires_at:
            return None
        if required_scope and required_scope not in record.scopes:
            return None
        return record


class LoreMcpServer:
    def __init__(self, oauth: McpOAuthService) -> None:
        self.oauth = oauth
        self.tools: dict[str, dict[str, Any]] = {}

    def register_tool(
        self,
        name: str,
        description: str,
        input_schema: dict[str, Any],
        handler: Callable[[dict[str, Any]], Any],
        required_scope: str | None = None,
    ) -> None:
        self.tools[name] = {
            "name": name,
            "description": description,
            "inputSchema": input_schema,
            "handler": handler,
            "requiredScope": required_scope,
        }

    def handle_message(
        self,
        request: dict[str, Any],
        record: McpTokenRecord | None,
        protocol_version: str | None = None,
    ) -> dict[str, Any]:
        req_id = request.get("id")
        method = request.get("method")
        if (
            request.get("jsonrpc") != "2.0"
            or not isinstance(method, str)
            or req_id is None
        ):
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32600, "message": "Invalid Request"},
            }
        meta = request.get("_meta") or {}
        version = str(meta.get(META_KEY) or protocol_version or "")
        if version != MCP_PROTOCOL_VERSION:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32022, "message": "UnsupportedProtocolVersionError"},
            }
        if method == "server/discover":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "resultType": "complete",
                    "supportedVersions": [MCP_PROTOCOL_VERSION],
                    "capabilities": {"tools": {"listChanged": False}},
                    "_meta": {
                        "serverInfo": {"name": "lore-capstone", "version": VERSION}
                    },
                },
            }
        if method == "tools/list":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "tools": [
                        {
                            "name": t["name"],
                            "description": t["description"],
                            "inputSchema": t["inputSchema"],
                        }
                        for t in self.tools.values()
                    ]
                },
            }
        if method == "tools/call":
            params = request.get("params") or {}
            name = str(params.get("name", ""))
            tool = self.tools.get(name)
            if tool is None:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32602, "message": f"Unknown tool: {name}"},
                }
            required = tool.get("requiredScope")
            if required and (not record or required not in record.scopes):
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32600, "message": "insufficient_scope"},
                }
            try:
                value = tool["handler"](params.get("arguments") or {})
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(value)}]
                    },
                }
            except Exception as error:  # noqa: BLE001
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [
                            {"type": "text", "text": f"Tool execution failed: {error}"}
                        ],
                        "isError": True,
                    },
                }
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Method not found: {method}"},
        }


def oauth_of(service: LoreService) -> McpOAuthService:
    return service.state["oauth"]


def mcp_of(service: LoreService) -> LoreMcpServer:
    return service.state["mcp"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V3_CAPABILITIES)
    service.scopes.extend(["tools:read", "tools:execute", "mcp:register"])
    oauth = McpOAuthService(lambda: service.now())
    mcp = LoreMcpServer(oauth)

    def search(args: dict[str, Any]) -> list[dict[str, Any]]:
        session = service.state["mcpSession"]
        return retriever_of(service).retrieve(
            str(args.get("query", "")), session["tenantId"], session["accessGroups"]
        )

    mcp.register_tool(
        "search_docs",
        "Read-only document search",
        {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
        search,
        "tools:read",
    )
    mcp.register_tool(
        "draft_ticket",
        "Draft a ticket (write scope)",
        {
            "type": "object",
            "properties": {"title": {"type": "string"}},
            "required": ["title"],
        },
        lambda args: f"ticket:{args.get('title', '')}",
        "tools:execute",
    )
    service.state["oauth"] = oauth
    service.state["mcp"] = mcp
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/oauth/token")
        async def token(request: Request):
            body = await _json(request)
            if (
                body.get("grantType") != "client_credentials"
                or not body.get("clientId")
                or body.get("clientSecret") is None
                or not body.get("scope")
            ):
                return JSONResponse(
                    {"error": "invalid client_credentials request"}, 400
                )
            try:
                return oauth_of(svc).issue_token(
                    str(body["clientId"]), str(body["clientSecret"]), str(body["scope"])
                )
            except ValueError as error:
                return JSONResponse({"error": str(error)}, 401)

        @app.post("/mcp")
        async def mcp_route(request: Request):
            header = request.headers.get("Authorization", "")
            bearer = header[7:] if header.startswith("Bearer ") else ""
            body = await _json(request)
            record = oauth_of(svc).verify_token(bearer)
            if not record:
                return JSONResponse(
                    {"error": "invalid or expired token"},
                    401,
                    headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
                )
            name = str((body.get("params") or {}).get("name", ""))
            tool = mcp_of(svc).tools.get(name)
            required = tool.get("requiredScope") if tool else None
            if required and required not in record.scopes:
                return JSONResponse(
                    {"error": f"missing scope {required}"},
                    403,
                    headers={
                        "WWW-Authenticate": f'Bearer error="insufficient_scope", scope="{required}"'
                    },
                )
            svc.state["mcpSession"] = {
                "tenantId": record.tenant_id,
                "accessGroups": record.access_groups,
            }
            return mcp_of(svc).handle_message(
                body, record, request.headers.get("MCP-Protocol-Version")
            )

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_json = _P._json
