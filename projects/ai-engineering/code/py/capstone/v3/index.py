# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v3 = v2 + MCP over Streamable HTTP with scoped OAuth tokens.

The MCP revision is stateless: each request carries its protocol version in params._meta
and in the MCP-Protocol-Version header, and the two must be equal. Authorisation failures
are HTTP statuses (401 invalid token, 403 insufficient scope), not JSON-RPC errors. The
Mcp-Method header (and Mcp-Name for tools/call) must mirror the body too, so that a proxy
that routes on headers sees what the server will run.
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response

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
HeldBackError = _P.HeldBackError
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
ApprovalError = _P.ApprovalError
LoreAgentRuntime = _P.LoreAgentRuntime
BASE_CAPABILITIES = _P.BASE_CAPABILITIES
BASE_SCOPES = _P.BASE_SCOPES
ACCESS = _P.ACCESS
provider_key = _P.provider_key
owner_key = _P.owner_key
require_scope = _P.require_scope
retriever_of = _P.retriever_of
start_server = _P.start_server
agent_plan_request = _P.agent_plan_request
agent_of = _P.agent_of
_deny = _P._deny

VERSION = "v3"
V3_CAPABILITIES = ["mcp.streamable-http", "mcp.scoped-oauth"]
MCP_PROTOCOL_VERSION = "2026-07-28"
VERSION_KEY = "io.modelcontextprotocol/protocolVersion"
CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities"
SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo"


@dataclass
class McpClientRecord:
    client_id: str
    secret_hash: str
    allowed_scopes: list[str]
    tenant_id: str
    access_groups: list[str]


@dataclass
class McpTokenRecord:
    client_id: str
    scopes: list[str]
    tenant_id: str
    access_groups: list[str]
    expires_at: int


@dataclass
class McpHttpResponse:
    """What goes back over HTTP: a refused scope has a challenge, the rest has a body."""

    status: int
    www_authenticate: str | None = None
    body: dict[str, Any] | None = None


def _object(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


class McpOAuthService:
    def __init__(self, clock: Callable[[], int] | None = None) -> None:
        self.clock = clock or (lambda: int(__import__("time").time()))
        self.clients: dict[str, McpClientRecord] = {}
        # Keyed by the SHA-256 of the token: a leaked store holds no usable token.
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

    def authenticates(self, client_id: str, client_secret: str) -> bool:
        """Whether the client exists and the secret is its own."""
        client = self.clients.get(client_id)
        return client is not None and self._hash(client_secret) == client.secret_hash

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
        # 32 random bytes. A hash of the client id and the time can be guessed.
        token = f"mcp_{secrets.token_urlsafe(32)}"
        self.tokens[self._hash(token)] = McpTokenRecord(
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
        record = self.tokens.get(self._hash(token))
        if not record or now >= record.expires_at:
            return None
        if required_scope and required_scope not in record.scopes:
            return None
        return record


def decode_mcp_header(value: str | None) -> str | None:
    """A header value may be `=?base64?...?=` when the plain text is not header-safe."""
    if value and value.startswith("=?base64?") and value.endswith("?="):
        try:
            return base64.b64decode(value[len("=?base64?") : -2]).decode("utf-8")
        except ValueError:
            return value  # not base64 after all, so it will not match the body
    return value


class LoreMcpServer:
    def __init__(self, oauth: McpOAuthService) -> None:
        self.oauth = oauth
        self.tools: dict[str, dict[str, Any]] = {}

    def register_tool(
        self,
        name: str,
        description: str,
        input_schema: dict[str, Any],
        handler: Callable[[dict[str, Any], McpTokenRecord], Any],
        required_scope: str | None = None,
    ) -> None:
        """The handler gets the token record, which says whose data it may read."""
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
        record: McpTokenRecord,
        header_version: str | None = None,
        mirrored: dict[str, str | None] | None = None,
    ) -> McpHttpResponse:
        req_id = request.get("id")
        method = request.get("method")

        def ok(**result: Any) -> McpHttpResponse:
            body = {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"resultType": "complete", **result},
            }
            return McpHttpResponse(200, body=body)

        def fail(status: int, code: int, message: str, **data: Any) -> McpHttpResponse:
            error: dict[str, Any] = {"code": code, "message": message}
            if data:
                error["data"] = data
            return McpHttpResponse(
                status, body={"jsonrpc": "2.0", "id": req_id, "error": error}
            )

        if (
            request.get("jsonrpc") != "2.0"
            or not isinstance(method, str)
            or req_id is None
        ):
            return fail(400, -32600, "Invalid Request")
        params = _object(request.get("params"))
        meta = _object(params.get("_meta"))
        version = meta.get(VERSION_KEY)
        if not isinstance(version, str) or not isinstance(
            meta.get(CAPABILITIES_KEY), dict
        ):
            return fail(400, -32602, "Invalid params: missing required _meta fields")
        # A proxy may route on the header, so header and body must say the same.
        if header_version != version:
            return fail(
                400,
                -32020,
                f"Header mismatch: MCP-Protocol-Version is '{header_version or ''}', the body says '{version}'",
            )
        # Mcp-Method (and Mcp-Name for tools/call) must mirror the body, so that a proxy
        # that routes on headers sees what the server will run.
        body_name = params.get("name")
        if mirrored is None:
            mirrored = {"method": method, "name": body_name}
        if mirrored.get("method") != method:
            sent = mirrored.get("method") or ""
            return fail(
                400,
                -32020,
                f"Header mismatch: Mcp-Method is '{sent}', the body says '{method}'",
            )
        if (
            method == "tools/call"
            and decode_mcp_header(mirrored.get("name")) != body_name
        ):
            sent = mirrored.get("name") or ""
            return fail(
                400,
                -32020,
                f"Header mismatch: Mcp-Name is '{sent}', the body says '{body_name}'",
            )
        # Only a request that says the same thing twice is checked for its version.
        if version != MCP_PROTOCOL_VERSION:
            return fail(
                400,
                -32022,
                "Unsupported protocol version",
                supported=[MCP_PROTOCOL_VERSION],
                requested=version,
            )

        if method == "server/discover":
            return ok(
                supportedVersions=[MCP_PROTOCOL_VERSION],
                capabilities={"tools": {"listChanged": False}},
                _meta={SERVER_INFO_KEY: {"name": "lore-capstone", "version": VERSION}},
                ttlMs=3_600_000,
                cacheScope="public",
            )
        if method == "tools/list":
            return ok(
                tools=[
                    {
                        "name": t["name"],
                        "description": t["description"],
                        "inputSchema": t["inputSchema"],
                    }
                    for t in self.tools.values()
                ],
                # Clients may cache the list for five minutes, but not share it between tokens.
                ttlMs=300_000,
                cacheScope="private",
            )
        if method == "tools/call":
            name = str(params.get("name") or "")
            tool = self.tools.get(name)
            if tool is None:
                return fail(200, -32602, f"Unknown tool: {name}")
            required = tool["requiredScope"]
            if required and required not in record.scopes:
                return McpHttpResponse(
                    403,
                    www_authenticate=(
                        f'Bearer error="insufficient_scope", scope="{required}"'
                    ),
                )
            try:
                value = tool["handler"](_object(params.get("arguments")), record)
                text = json.dumps(value)
                return ok(content=[{"type": "text", "text": text}], isError=False)
            except Exception as error:  # noqa: BLE001
                text = f"Tool execution failed: {error}"
                return ok(content=[{"type": "text", "text": text}], isError=True)
        return fail(404, -32601, f"Method not found: {method}")


def oauth_of(service: LoreService) -> McpOAuthService:
    return service.state["oauth"]


def mcp_of(service: LoreService) -> LoreMcpServer:
    return service.state["mcp"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V3_CAPABILITIES)
    service.scopes.extend(["tools:read", "tools:execute"])
    # The names this service answers MCP requests under. Add your own when you deploy it.
    service.state["public_hosts"] = {"localhost", "127.0.0.1", "::1"}
    oauth = McpOAuthService(lambda: service.now())
    mcp = LoreMcpServer(oauth)

    def search(args: dict[str, Any], record: McpTokenRecord) -> list[dict[str, Any]]:
        results = retriever_of(service).retrieve(
            str(args.get("query", "")), record.tenant_id, record.access_groups
        )
        return [
            {
                "docId": r.doc_id,
                "title": r.title,
                "snippet": r.snippet,
                "score": r.score,
            }
            for r in results
        ]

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

    def draft_ticket(args: dict[str, Any], record: McpTokenRecord) -> dict[str, str]:
        # The same queue as /agent/turn: /agent/approve decides, not the MCP client.
        session = UserSession(
            user_id=f"mcp:{record.client_id}",
            tenant_id=record.tenant_id,
            role="mcp-client",
            access_groups=record.access_groups,
            scopes=record.scopes,
            expires_at=record.expires_at,
        )
        call = agent_of(service).request_approval("draft_ticket", args, session)
        return {"status": "paused_for_approval", "callId": call["id"]}

    mcp.register_tool(
        "draft_ticket",
        "Ask for a ticket; a person of the tenant has to approve it",
        {
            "type": "object",
            "properties": {"title": {"type": "string"}, "body": {"type": "string"}},
            "required": ["title", "body"],
        },
        draft_ticket,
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
        # RFC 9728: where a client learns which authorization server guards
        # /mcp. Served at the path-inserted URI for the resource and at the
        # root, which MCP clients try when the 401 names no metadata URL.
        def resource_metadata(request: Request) -> dict[str, Any]:
            origin = _origin(request, svc)
            return {
                "resource": f"{origin}/mcp",
                "authorization_servers": [origin],
                "scopes_supported": ["tools:read", "tools:execute"],
                "bearer_methods_supported": ["header"],
            }

        @app.get("/.well-known/oauth-protected-resource/mcp")
        async def mcp_resource_metadata(request: Request):
            return resource_metadata(request)

        @app.get("/.well-known/oauth-protected-resource")
        async def root_resource_metadata(request: Request):
            return resource_metadata(request)

        # RFC 8414: the authorization server's own metadata, so a client can
        # find the token endpoint from the issuer named above.
        @app.get("/.well-known/oauth-authorization-server")
        async def authorization_server_metadata(request: Request):
            origin = _origin(request, svc)
            return {
                "issuer": origin,
                "token_endpoint": f"{origin}/oauth/token",
                "grant_types_supported": ["client_credentials"],
                "token_endpoint_auth_methods_supported": [
                    "client_secret_basic",
                    "client_secret_post",
                ],
                "scopes_supported": ["tools:read", "tools:execute"],
            }

        # RFC 6749 section 4.4: a form-encoded body with grant_type, and the
        # client's credentials in HTTP Basic or in the body (section 2.3.1).
        @app.post("/oauth/token")
        async def token(request: Request):
            def oauth_error(status: int, error: str, description: str) -> JSONResponse:
                headers = {"Cache-Control": "no-store"}
                if status == 401:
                    headers["WWW-Authenticate"] = 'Basic realm="lore"'
                return JSONResponse(
                    {"error": error, "error_description": description},
                    status,
                    headers=headers,
                )

            content_type = request.headers.get("Content-Type", "")
            if not content_type.startswith("application/x-www-form-urlencoded"):
                return oauth_error(
                    400,
                    "invalid_request",
                    "the body must be application/x-www-form-urlencoded",
                )
            raw = (await request.body()).decode("utf-8", errors="replace")
            form = {key: values[0] for key, values in parse_qs(raw).items()}
            client_id = form.get("client_id", "")
            client_secret = form.get("client_secret")
            basic = request.headers.get("Authorization", "")
            if basic.startswith("Basic "):
                try:
                    decoded = base64.b64decode(basic[6:]).decode("utf-8")
                except ValueError:
                    decoded = ""
                name, colon, secret = decoded.partition(":")
                if colon and name:
                    client_id, client_secret = unquote(name), unquote(secret)
            grant_type = form.get("grant_type")
            if not grant_type:
                return oauth_error(400, "invalid_request", "grant_type is missing")
            if grant_type != "client_credentials":
                return oauth_error(
                    400,
                    "unsupported_grant_type",
                    "only client_credentials is supported",
                )
            if not client_id or client_secret is None:
                return oauth_error(
                    401, "invalid_client", "client authentication failed"
                )
            scope = form.get("scope", "")
            if not scope:
                return oauth_error(400, "invalid_scope", "scope is required")
            oauth = oauth_of(svc)
            if not oauth.authenticates(client_id, client_secret):
                return oauth_error(
                    401, "invalid_client", "client authentication failed"
                )
            try:
                issued = oauth.issue_token(client_id, client_secret, scope)
            except ValueError as error:
                return oauth_error(400, "invalid_scope", str(error))
            return JSONResponse(
                {
                    "access_token": issued["accessToken"],
                    "token_type": issued["tokenType"],
                    "expires_in": issued["expiresIn"],
                    "scope": scope,
                },
                headers={"Cache-Control": "no-store"},
            )

        # Revision 2026-07-28 has no GET stream and no sessions to DELETE.
        @app.get("/mcp")
        async def mcp_get() -> Response:
            return Response(status_code=405, headers={"Allow": "POST"})

        @app.delete("/mcp")
        async def mcp_delete() -> Response:
            return Response(status_code=405, headers={"Allow": "POST"})

        @app.post("/mcp")
        async def mcp_route(request: Request):
            # DNS rebinding: a web page must not reach this endpoint through the browser.
            # A request from another origin is refused before anything else is read.
            # In that attack the page's own name points here, so its Origin equals the Host:
            # `_origin` therefore first refuses a Host that is not one of our names.
            own = _origin(request, svc)
            origin = request.headers.get("Origin")
            if origin is not None and origin != own:
                return JSONResponse({"error": "origin not allowed"}, 403)
            header = request.headers.get("Authorization", "")
            bearer = header[7:] if header.startswith("Bearer ") else ""
            record = oauth_of(svc).verify_token(bearer)
            if not record:
                # RFC 9728 section 5.1: the challenge names the metadata URL.
                metadata = f"{own}/.well-known/oauth-protected-resource/mcp"
                return JSONResponse(
                    {"error": "invalid or expired token"},
                    401,
                    headers={
                        "WWW-Authenticate": (
                            f'Bearer resource_metadata="{metadata}", error="invalid_token"'
                        )
                    },
                )
            # The body is read only once the caller is known.
            body = await _json(request)
            reply = mcp_of(svc).handle_message(
                body,
                record,
                request.headers.get("MCP-Protocol-Version"),
                {
                    "method": request.headers.get("Mcp-Method"),
                    "name": request.headers.get("Mcp-Name"),
                },
            )
            challenge = reply.www_authenticate
            if challenge:
                # A 403 names the metadata URL too, so a client can ask for the missing scope.
                metadata = f"{own}/.well-known/oauth-protected-resource/mcp"
                challenge = f'{challenge}, resource_metadata="{metadata}"'
            return JSONResponse(
                reply.body or {"error": "insufficient scope"},
                reply.status,
                headers={"WWW-Authenticate": challenge} if challenge else None,
            )

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_json = _P._json


def _origin(request: Request, service: LoreService) -> str:
    """The scheme and host the request came to, when the host is one of this service's names."""
    if request.url.hostname not in service.state["public_hosts"]:
        raise AccessDeniedError(403, "host not allowed")
    return f"{request.url.scheme}://{request.url.netloc}"
