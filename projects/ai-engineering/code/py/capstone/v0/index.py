# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v0 - the base of the cumulative build (Python track).

A real FastAPI service carrying the four pieces every later version inherits: scoped
session credentials, an SSE stream with cursor replay, a provider seam fed by recorded
fixtures, and a capability manifest. Nothing downstream re-implements these.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any, cast

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse

VERSION = "v0"
BASE_CAPABILITIES = [
    "http.sse",
    "auth.scoped-sessions",
    "provider.recorded-fixtures",
    "events.replay",
]
BASE_SCOPES = ["chat:read", "events:read", "admin"]
ACCESS = {"denied": "Cross-tenant access denied"}


@dataclass(frozen=True)
class UserSession:
    user_id: str
    tenant_id: str
    role: str
    access_groups: list[str]
    scopes: list[str]
    expires_at: int


def owner_key(tenant_id: str, user_id: str) -> str:
    """Whose data this is. A user id is only unique inside its tenant."""
    return json.dumps([tenant_id, user_id], separators=(",", ":"), ensure_ascii=False)


class LoreAuthManager:
    """Signed, scoped credential.

    Without a configured key each process makes its own: a default written in the source
    would let every reader of the source sign a session.
    """

    def __init__(self, secret_key: str | None = None) -> None:
        self.secret_key = secret_key or secrets.token_hex(32)

    def _sign(self, encoded: str) -> str:
        return hmac.new(
            self.secret_key.encode("utf-8"), encoded.encode("utf-8"), hashlib.sha256
        ).hexdigest()[:32]

    def create_session_token(
        self,
        user_id: str,
        tenant_id: str,
        role: str = "member",
        access_groups: list[str] | None = None,
        scopes: list[str] | None = None,
        ttl_seconds: int = 3600,
        now_seconds: int = 0,
    ) -> str:
        session = {
            "userId": user_id,
            "tenantId": tenant_id,
            "role": role,
            # Only a missing list gets the default: an empty one means "nothing".
            "accessGroups": ["public"] if access_groups is None else list(access_groups),
            "scopes": ["chat:read", "events:read"] if scopes is None else list(scopes),
            "expiresAt": now_seconds + ttl_seconds,
        }
        encoded = (
            base64.urlsafe_b64encode(
                json.dumps(session, separators=(",", ":")).encode("utf-8")
            )
            .decode("ascii")
            .rstrip("=")
        )
        return f"lore.{encoded}.{self._sign(encoded)}"

    def verify_session_token(
        self, token: str, now_seconds: int = 0
    ) -> UserSession | None:
        parts = token.split(".")
        if len(parts) != 3 or parts[0] != "lore":
            return None
        # Bytes, because compare_digest raises for a string that is not ASCII.
        if not hmac.compare_digest(self._sign(parts[1]).encode(), parts[2].encode()):
            return None
        try:
            padded = parts[1] + "=" * (-len(parts[1]) % 4)
            data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
            if (
                now_seconds > int(data["expiresAt"])
                or not isinstance(data["accessGroups"], list)
                or not isinstance(data["scopes"], list)
            ):
                return None
            return UserSession(
                user_id=str(data["userId"]),
                tenant_id=str(data["tenantId"]),
                role=str(data["role"]),
                access_groups=[str(g) for g in data["accessGroups"]],
                scopes=[str(s) for s in data["scopes"]],
                expires_at=int(data["expiresAt"]),
            )
        except (ValueError, KeyError, TypeError):
            return None


@dataclass(frozen=True)
class StreamEvent:
    id: int
    event: str
    data: str


class LoreStreamingChat:
    """One append-only SSE buffer per user.

    A replay can only return the caller's own events. Later versions add their own
    event names.
    """

    def __init__(self) -> None:
        self._buffers: dict[str, list[StreamEvent]] = {}

    def emit(
        self, owner: UserSession, event: str, payload: dict[str, Any]
    ) -> StreamEvent:
        key = owner_key(owner.tenant_id, owner.user_id)
        buffer = self._buffers.setdefault(key, [])
        record = StreamEvent(
            len(buffer) + 1, event, json.dumps(payload, separators=(",", ":"))
        )
        buffer.append(record)
        return record

    def delete_owner(self, owner: str) -> None:
        """v6 erases a user and then counts what is left; `owner` is an `owner_key`."""
        self._buffers.pop(owner, None)

    def copies_of(self, owner: str) -> int:
        return len(self._buffers.get(owner, []))

    def frame(self, record: StreamEvent) -> str:
        return f"id: {record.id}\nevent: {record.event}\ndata: {record.data}\n\n"

    def get_events_since(self, owner: UserSession, cursor: int) -> list[StreamEvent]:
        buffer = self._buffers.get(owner_key(owner.tenant_id, owner.user_id), [])
        return [e for e in buffer if e.id > cursor]


@dataclass
class ProviderRequest:
    purpose: str
    model: str
    tenant_id: str
    messages: list[dict[str, str]]
    contextual: bool = False


@dataclass
class ProviderResponse:
    provider: str
    model: str
    tokens: list[str]
    usage: dict[str, int]
    retained: bool
    metadata: dict[str, Any] = field(default_factory=dict)


def provider_key(request: ProviderRequest) -> str:
    payload = {
        "purpose": request.purpose,
        "model": request.model,
        "tenantId": request.tenant_id,
        "contextual": request.contextual,
        "messages": request.messages,
    }
    return hashlib.sha256(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    ).hexdigest()[:24]


class ProviderFixtureMissingError(Exception):
    def __init__(self, key: str) -> None:
        super().__init__(f"No recorded provider fixture for request {key}")
        self.key = key


class RecordedProvider:
    def __init__(self, recordings: dict[str, ProviderResponse] | None = None) -> None:
        self.recordings = recordings or {}

    def complete(self, request: ProviderRequest) -> ProviderResponse:
        key = provider_key(request)
        response = self.recordings.get(key)
        if response is None:
            raise ProviderFixtureMissingError(key)
        return ProviderResponse(**vars(response))


class AccessDeniedError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


class HeldBackError(Exception):
    """A guard held back what the model wrote (v6). Its tokens were spent all the same."""

    def __init__(self, message: str, usage: dict[str, int]) -> None:
        super().__init__(message)
        self.usage = usage


@dataclass(eq=False)  # one object for each request, so v6 can keep a note beside it
class ChatContextInput:
    prompt: str
    tenant_id: str
    session: UserSession
    model: str = "lore-local"


@dataclass
class ChatContext:
    context: str | None = None
    citations: list[dict[str, str]] = field(default_factory=list)
    # True when a part of the context is for this user only: such an answer is not cached.
    personal: bool = False


@dataclass
class PreparedAnswer:
    tokens: list[str] = field(default_factory=list)
    violation: str | None = None


class LoreService:
    def __init__(
        self,
        secret_key: str | None = None,
        provider: RecordedProvider | None = None,
        clock: Callable[[], int] | None = None,
        allow_dev_sessions: bool = False,
    ) -> None:
        """`allow_dev_sessions` opens POST /auth/session.

        That route gives anyone a session for any tenant and scope. It is for local
        development only: in production an identity provider signs people in.
        """
        self.options: dict[str, Any] = {
            "secret_key": secret_key,
            "provider": provider,
            "clock": clock,
            "allow_dev_sessions": allow_dev_sessions,
        }
        self.clock = clock
        self.auth = LoreAuthManager(secret_key)
        self.provider = provider or RecordedProvider()
        self.stream = LoreStreamingChat()
        self.capabilities = list(BASE_CAPABILITIES)
        self.scopes = list(BASE_SCOPES)
        self.usage = {"input_tokens": 0, "output_tokens": 0}
        self.state: dict[str, Any] = {}

    def now(self) -> int:
        import time

        return self.clock() if self.clock else int(time.time())

    def assert_scope(self, session: UserSession, scope: str) -> None:
        if scope not in session.scopes:
            raise AccessDeniedError(403, f"Missing required scope: {scope}")

    def assert_tenant(self, session: UserSession, tenant_id: str) -> None:
        if session.tenant_id != tenant_id:
            raise AccessDeniedError(403, ACCESS["denied"])

    def build_chat_request(
        self, model: str, prompt: str, tenant_id: str, context: str | None = None
    ) -> ProviderRequest:
        content = f"{prompt}\n\nContext:\n{context}" if context else prompt
        return ProviderRequest(
            purpose="chat",
            model=model,
            tenant_id=tenant_id,
            messages=[
                {
                    "role": "system",
                    "content": "Answer using only the supplied context.",
                },
                {"role": "user", "content": content},
            ],
            contextual=bool(context),
        )

    def complete(
        self, request: ProviderRequest, caller: UserSession | None = None
    ) -> ProviderResponse:
        """The one way to a model.

        v5 traces it, v6 guards it and v7 checks quota and policy, so no route calls the
        provider itself. `caller` is the user who waits for the answer.
        """
        response = self.provider.complete(request)
        self.usage["input_tokens"] += response.usage["inputTokens"]
        self.usage["output_tokens"] += response.usage["outputTokens"]
        return response

    def chat_context(self, input: ChatContextInput) -> ChatContext:
        return ChatContext()

    def guard_input(self, input: ChatContextInput) -> str:
        return input.prompt

    def guard_context(self, context: ChatContext) -> str | None:
        return None

    def cached_answer(self, input: ChatContextInput) -> str | None:
        return None

    def remember_answer(self, input: ChatContextInput, tokens: list[str]) -> None:
        return None

    def prepare_answer(
        self, response: ProviderResponse, request: ProviderRequest
    ) -> PreparedAnswer:
        return PreparedAnswer(tokens=list(response.tokens))


def create_service(**options: Any) -> LoreService:
    return LoreService(**options)


def require_scope(service: LoreService, scope: str):
    def dependency(request: Request) -> UserSession:
        header = request.headers.get("Authorization", "")
        token = header[7:] if header.startswith("Bearer ") else ""
        session = service.auth.verify_session_token(token, service.now())
        if not session:
            raise JSONResponseError(
                401,
                "invalid or expired credential",
                {"WWW-Authenticate": 'Bearer error="invalid_token"'},
            )
        if scope not in session.scopes:
            raise JSONResponseError(
                403,
                f"missing scope {scope}",
                {
                    "WWW-Authenticate": f'Bearer error="insufficient_scope", scope="{scope}"'
                },
            )
        return session

    return dependency


class JSONResponseError(Exception):
    def __init__(self, status: int, message: str, headers: dict[str, str]) -> None:
        super().__init__(message)
        self.status = status
        self.headers = headers


def _deny(error: Exception) -> JSONResponse:
    status = getattr(error, "status", 403)
    return JSONResponse(
        {"error": str(error)},
        status,
        headers={"WWW-Authenticate": 'Bearer error="insufficient_scope"'},
    )


async def _json(request: Request) -> dict[str, Any]:
    """The JSON object in the body. Anything else, such as `null` or broken JSON, counts as empty."""
    try:
        body: object = await request.json()
    except ValueError:
        return {}
    return cast(dict[str, Any], body) if isinstance(body, dict) else {}


AppType = FastAPI


def create_app(
    service: LoreService, extend: Callable[[FastAPI, LoreService], None] | None = None
) -> FastAPI:
    app = FastAPI()

    # A refusal from any layer below a route: injection, provider policy, quota.
    @app.exception_handler(AccessDeniedError)
    async def refused(_request: Request, error: AccessDeniedError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": str(error)}, error.status)

    @app.exception_handler(HeldBackError)
    async def held_back(_request: Request, error: HeldBackError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": str(error)}, 502)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": VERSION}

    @app.get("/capabilities")
    def capabilities() -> dict[str, Any]:
        return {
            "version": VERSION,
            "capabilities": service.capabilities,
            "scopes": service.scopes,
            "transport": "streamable-http + server-sent events",
        }

    @app.post("/auth/session")
    async def session(request: Request):
        if not service.options["allow_dev_sessions"]:
            return JSONResponse({"error": "development sessions are switched off"}, 403)
        body = await _json(request)
        if not body.get("userId") or not body.get("tenantId"):
            return JSONResponse({"error": "userId and tenantId are required"}, 400)
        token = service.auth.create_session_token(
            str(body["userId"]),
            str(body["tenantId"]),
            role=body.get("role", "member"),
            access_groups=body.get("accessGroups"),
            scopes=body.get("scopes"),
            ttl_seconds=body.get("ttlSeconds", 3600),
            now_seconds=service.now(),
        )
        return {
            "token": token,
            "tokenType": "Bearer",
            "session": service.auth.verify_session_token(token, service.now()),
        }

    @app.post("/chat")
    async def chat(request: Request):
        try:
            session = require_scope(service, "chat:read")(request)
        except JSONResponseError as error:
            return JSONResponse(
                {"error": str(error)}, error.status, headers=error.headers
            )
        body = await _json(request)
        prompt = body.get("prompt")
        if not isinstance(prompt, str) or not prompt.strip():
            return JSONResponse({"error": "prompt must be a non-empty string"}, 400)
        tenant_id = body.get("tenantId", session.tenant_id)
        try:
            service.assert_tenant(session, tenant_id)
        except AccessDeniedError as error:
            return _deny(error)
        hook = ChatContextInput(
            prompt=prompt,
            tenant_id=tenant_id,
            session=session,
            model=body.get("model", "lore-local"),
        )

        def emit(event: str, payload: dict[str, Any]) -> str:
            """Store an event under this user and return it as an SSE frame."""
            return service.stream.frame(service.stream.emit(session, event, payload))

        try:
            context = service.chat_context(hook)
            violation = service.guard_context(context)
            if violation:
                return StreamingResponse(
                    iter(
                        [
                            emit(
                                "held_back",
                                {
                                    "reason": f"untrusted retrieved content blocked: {violation}"
                                },
                            ),
                            emit("finish", {"reason": "held_back"}),
                        ]
                    ),
                    media_type="text/event-stream",
                )
            safe_prompt = service.guard_input(hook)
            # An answer with this user's own context is theirs alone: neither read nor stored.
            cached = None if context.personal else service.cached_answer(hook)
        except AccessDeniedError as error:
            return _deny(error)

        if cached is not None:

            def cached_frames() -> Iterator[str]:
                yield emit(
                    "meta",
                    {
                        "version": VERSION,
                        "capabilities": service.capabilities,
                        "cached": True,
                    },
                )
                for citation in context.citations:
                    yield emit("citation", citation)
                yield emit("token", {"token": cached})
                yield emit("finish", {"reason": "cache"})

            return StreamingResponse(cached_frames(), media_type="text/event-stream")

        provider_request = service.build_chat_request(
            model=hook.model,
            prompt=safe_prompt,
            tenant_id=tenant_id,
            context=context.context,
        )
        try:
            response = service.complete(provider_request, session)
        except AccessDeniedError:
            raise
        except Exception:  # noqa: BLE001
            # Do not leak fixture keys to callers; tests assert the typed seam directly.
            return JSONResponse({"error": "upstream provider unavailable"}, 502)
        prepared = service.prepare_answer(response, provider_request)

        def frames() -> Iterator[str]:
            yield emit(
                "meta",
                {
                    "version": VERSION,
                    "capabilities": service.capabilities,
                    "requestKey": provider_key(provider_request),
                },
            )
            for citation in context.citations:
                yield emit("citation", citation)
            if prepared.violation:
                yield emit("held_back", {"reason": prepared.violation})
            else:
                if not context.personal:
                    service.remember_answer(hook, prepared.tokens)
                for token in prepared.tokens:
                    yield emit("token", {"token": token})
                yield emit(
                    "usage",
                    {
                        "inputTokens": response.usage["inputTokens"],
                        "outputTokens": response.usage["outputTokens"],
                    },
                )
            yield emit(
                "finish", {"reason": "held_back" if prepared.violation else "stop"}
            )

        return StreamingResponse(frames(), media_type="text/event-stream")

    @app.get("/events")
    def events(request: Request, cursor: int = 0, tenantId: str | None = None):
        try:
            session = require_scope(service, "events:read")(request)
        except JSONResponseError as error:
            return JSONResponse(
                {"error": str(error)}, error.status, headers=error.headers
            )
        tenant = tenantId or session.tenant_id
        try:
            service.assert_tenant(session, tenant)
        except AccessDeniedError as error:
            return _deny(error)
        return {"tenantId": tenant, "events": service.stream.get_events_since(session, cursor)}

    if extend:
        extend(app, service)
    return app


def start_server(app: FastAPI, port: int = 0):
    """Real uvicorn server; tests use TestClient or a loopback socket."""
    import uvicorn

    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
    return uvicorn.Server(config)
