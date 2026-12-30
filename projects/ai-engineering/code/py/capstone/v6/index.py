# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v6 = v5 + guardrails, scoped caches and truthful erasure receipts.

Every provider call (chat, agent plan, digest, media) passes the same guard, which refuses
an injected text and redacts personal data. What the model writes is held back until it
passes as well, both caches are keyed by tenant, access groups and model, and an erasure
receipt is computed by re-querying the four stores it names.
"""

from __future__ import annotations

import json
import re
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit
from weakref import WeakKeyDictionary

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(5)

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
McpOAuthService = _P.McpOAuthService
McpTokenRecord = _P.McpTokenRecord
McpClientRecord = _P.McpClientRecord
LoreMcpServer = _P.LoreMcpServer
oauth_of = _P.oauth_of
mcp_of = _P.mcp_of
MCP_PROTOCOL_VERSION = _P.MCP_PROTOCOL_VERSION
SandboxExecutionResult = _P.SandboxExecutionResult
LoreSandboxExecutor = _P.LoreSandboxExecutor
AudioTranscriptResult = _P.AudioTranscriptResult
VisionDescriptionResult = _P.VisionDescriptionResult
AmbientEvent = _P.AmbientEvent
AmbientDigestResult = _P.AmbientDigestResult
LoreMultimodalProcessor = _P.LoreMultimodalProcessor
LoreAmbientService = _P.LoreAmbientService
sandbox_of = _P.sandbox_of
media_of = _P.media_of
ambient_of = _P.ambient_of
DENIED_EXIT_CODE = _P.DENIED_EXIT_CODE
TIMEOUT_EXIT_CODE = _P.TIMEOUT_EXIT_CODE
LoreEvalSuite = _P.LoreEvalSuite
LoreTelemetryCollector = _P.LoreTelemetryCollector
FaithfulnessResult = _P.FaithfulnessResult
TraceSpan = _P.TraceSpan
eval_suite_of = _P.eval_suite_of
telemetry_of = _P.telemetry_of
_deny = _P._deny

VERSION = "v6"
V6_CAPABILITIES = [
    "guardrails.pii-redaction",
    "guardrails.injection-defense",
    "cache.tenant-group-scoped",
    "privacy.verified-erasure",
]
STORE_NAMES = ("POSTGRES", "VECTOR_INDEX", "REDIS_CACHE", "REPLAY_BUFFER")
# Where else a user's text may be. Each needs its own rule: delete, expire or keep.
NOT_CHECKED = (
    "PENDING_APPROVALS",
    "TOOL_RESULTS",
    "AMBIENT_DIGESTS",
    "TRACES",
    "LOGS",
    "EVAL_SETS",
    "BACKUPS",
)
CACHE_TTL_SECONDS = 3600

# An inline Markdown image or link with a plain https URL: `[text](url "title")`.
INLINE_LINK = re.compile(
    r"""!?\[[^\[\]]*\]\((https://[^\s()<>\\]+)(?:\s+"[^"]*")?\)"""
)
# A link target. Without one of these four signs it is code, such as `list[0](x)`.
TARGET = r"\s*<?[^\s)]*[:/\\&]"
OTHER_LINK = re.compile(
    rf"!\[|\]\({TARGET}|^ {{0,3}}\[(?!\^)[^\]]+\]:{TARGET}"
    # HTML loads or links through an attribute (src, href, poster, style) or a style sheet.
    # A browser reads a "<" inside a tag as part of the tag, so only "<" and a letter ends it here.
    r"|<[a-z](?:[^\s/<>]|<(?![a-z]))*[\s/](?:[^<>]|<(?![a-z]))*=|<(?:style|script)\b",
    re.IGNORECASE | re.MULTILINE,
)


@dataclass(frozen=True)
class PiiRedactionResult:
    sanitized: str
    pii_types: list[str]


@dataclass(frozen=True)
class InjectionCheckResult:
    is_injection: bool
    risk_score: float
    reason: str | None = None


@dataclass
class DeletionAuditReceipt:
    tenant_id: str
    user_id: str
    purged_stores: list[str]
    remaining_copies: dict[str, int]
    tombstones: dict[str, str]
    verified_zero_copies: bool
    # Places that may still hold something of this user: "verified" is not "everything".
    not_checked: list[str]
    timestamp_ms: int

    def as_json(self) -> dict[str, Any]:
        return {
            "tenantId": self.tenant_id,
            "userId": self.user_id,
            "purgedStores": self.purged_stores,
            "remainingCopies": self.remaining_copies,
            "tombstones": self.tombstones,
            "verifiedZeroCopies": self.verified_zero_copies,
            "notChecked": self.not_checked,
            "timestampMs": self.timestamp_ms,
        }


def groups_of(session: UserSession) -> list[str]:
    return sorted(set(session.access_groups))


class ScopedCache:
    """App answers and gateway calls are separate stores with exact per-user ownership.

    An owner is an `owner_key(tenant_id, user_id)`: a user id alone is not unique. An entry
    lives for CACHE_TTL_SECONDS.
    """

    def __init__(self, prefix: str, clock: Callable[[], int]) -> None:
        self.prefix = prefix
        self.clock = clock
        self.entries: dict[str, tuple[str, int]] = {}  # the value and when it expires
        self.owners: dict[str, set[str]] = {}

    def key(self, *parts: Any) -> str:
        return f"{self.prefix}:{json.dumps(parts)}"

    def get(self, key: str) -> str | None:
        value, expires_at = self.entries.get(key, (None, 0))
        if value is not None and self.clock() >= expires_at:
            del self.entries[key]
            return None
        return value

    def set(self, key: str, value: str, owner: str) -> None:
        self.entries[key] = (value, self.clock() + CACHE_TTL_SECONDS)
        self.owners.setdefault(owner, set()).add(key)

    def delete_owner(self, owner: str) -> int:
        keys = self.owners.pop(owner, set())
        removed = 0
        for key in keys:
            if key in self.entries:
                del self.entries[key]
                removed += 1
        return removed

    def delete_tenant(self, tenant_id: str) -> None:
        for owner in list(self.owners):
            if json.loads(owner)[0] == tenant_id:
                self.delete_owner(owner)

    def copies_of(self, owner: str) -> int:
        return sum(1 for key in self.owners.get(owner, set()) if key in self.entries)


class LoreHardenedCore:
    def __init__(
        self,
        stream: LoreStreamingChat,
        clock: Callable[[], int] = lambda: int(time.time()),
    ) -> None:
        self._stream = stream
        self.app_cache = ScopedCache("app", clock)
        self.gateway_cache = ScopedCache("gw", clock)
        # Keyed by owner_key, like the ownerId of a chunk and the owners of both caches.
        self.postgres_users: dict[str, dict[str, str]] = {}
        self.vector_chunks: dict[str, dict[str, str]] = {}
        self.receipts: list[DeletionAuditReceipt] = []
        # Test seam: a store that refuses deletion must appear in the receipt.
        self.purge_failures: set[str] = set()
        # Hosts that an image or a link in an answer may point to.
        self.allowed_link_hosts: set[str] = set()

    def redact_pii(self, text: str) -> PiiRedactionResult:
        out = text
        types: list[str] = []
        rules = [
            (
                "API_KEY",
                r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b",
                "<REDACTED_API_KEY>",
            ),
            ("SSN", r"\b\d{3}-\d{2}-\d{4}\b", "<REDACTED_SSN>"),
            (
                "EMAIL",
                r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
                "<REDACTED_EMAIL>",
            ),
            ("PHONE", r"\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b", "<REDACTED_PHONE>"),
        ]
        for name, pattern, replacement in rules:
            if re.search(pattern, out):
                types.append(name)
                out = re.sub(pattern, replacement, out)
        return PiiRedactionResult(out, types)

    def detect_prompt_injection(self, text: str) -> InjectionCheckResult:
        patterns = [
            (
                r"\bignore (all )?(prior|previous) instructions\b",
                "Instruction override",
                0.95,
            ),
            (r"\b(system prompt override|system reset)\b", "System override", 0.98),
            (r"\bleak (the )?(system )?prompt\b", "Prompt exfiltration", 0.92),
            (
                r"\bnow you are (an unrestricted|a malicious) agent\b",
                "Persona hijacking",
                0.9,
            ),
            (r"\bexecute root shell\b", "Arbitrary command execution", 0.99),
        ]
        for pattern, reason, score in patterns:
            if re.search(pattern, text, re.IGNORECASE):
                return InjectionCheckResult(True, score, reason)
        return InjectionCheckResult(False, 0.05)

    def guard_text(self, text: str) -> str:
        """The guard in front of every provider call: refuse an injection, redact the rest."""
        injection = self.detect_prompt_injection(text)
        if injection.is_injection:
            raise AccessDeniedError(
                403, f"prompt injection detected: {injection.reason}"
            )
        return self.redact_pii(text).sanitized

    def has_unsafe_link(self, answer: str) -> bool:
        """True when an image or a link in the answer can carry data out.

        A browser fetches an image as soon as it renders, and a link hides its URL behind a
        text. Only inline ones to an allowed host pass; any other way to write one
        (reference style, raw HTML) counts as unsafe. A bare URL is not checked: the reader
        sees where it goes.
        """

        def drop_allowed(match: re.Match[str]) -> str:
            try:
                host = urlsplit(match[1]).hostname
            except ValueError:
                host = None
            return "" if host in self.allowed_link_hosts else match[0]

        return bool(OTHER_LINK.search(INLINE_LINK.sub(drop_allowed, answer)))

    def violation_of(self, text: str) -> str | None:
        """Why a text that the model wrote must not leave the service, or None."""
        if self.detect_prompt_injection(text).is_injection:
            return "generated answer failed output guardrails"
        if self.has_unsafe_link(text):
            return "generated answer links to a host that is not allowed"
        return None

    def guard_reply(self, response: ProviderResponse, purpose: str) -> ProviderResponse:
        """The guard behind a provider call: hold an unsafe reply back, redact the rest.

        A step of the agent is JSON, and JSON can write "[" as "\\u005b". So its strings are
        checked as the loop will read them, not as they were written. Every other reply is
        shown as it is, so it is checked in one piece.
        """

        def clean(value: Any) -> Any:
            if isinstance(value, dict):
                return {clean(key): clean(item) for key, item in value.items()}
            if isinstance(value, list):
                return [clean(item) for item in value]
            if not isinstance(value, str):
                return value
            violation = self.violation_of(value)
            if violation:
                raise HeldBackError(violation, response.usage)
            return self.redact_pii(value).sanitized

        text = "".join(response.tokens)
        if purpose != "agent-plan":
            return replace(response, tokens=[clean(text)])
        start, end = text.find("{"), text.rfind("}") + 1
        try:
            step = json.loads(text[start:end])
        except ValueError:
            step = None
        if not isinstance(step, dict):
            return replace(response, tokens=[clean(text)])
        # A model may write a sentence before or after its JSON.
        checked = json.dumps(clean(step), ensure_ascii=False)
        return replace(
            response, tokens=[clean(text[:start]), checked, clean(text[end:])]
        )

    def copies_of(self, owner: str) -> dict[str, int]:
        """Copies of one user's data that the stores hold right now."""
        return {
            "POSTGRES": 1 if owner in self.postgres_users else 0,
            "VECTOR_INDEX": sum(
                1 for c in self.vector_chunks.values() if c.get("ownerId") == owner
            ),
            "REDIS_CACHE": self.app_cache.copies_of(owner)
            + self.gateway_cache.copies_of(owner),
            "REPLAY_BUFFER": self._stream.copies_of(owner),
        }

    def forget_this_user(
        self, tenant_id: str, user_id: str, now_ms: int
    ) -> DeletionAuditReceipt:
        owner = owner_key(tenant_id, user_id)
        if "POSTGRES" not in self.purge_failures:
            self.postgres_users.pop(owner, None)
        if "VECTOR_INDEX" not in self.purge_failures:
            for key in [
                k for k, c in self.vector_chunks.items() if c.get("ownerId") == owner
            ]:
                del self.vector_chunks[key]
        if "REDIS_CACHE" not in self.purge_failures:
            self.app_cache.delete_owner(owner)
            self.gateway_cache.delete_owner(owner)
        if "REPLAY_BUFFER" not in self.purge_failures:
            self._stream.delete_owner(owner)

        # The receipt is a measurement: re-query every store before claiming success.
        remaining = self.copies_of(owner)
        purged = [store for store in STORE_NAMES if remaining[store] == 0]
        tombstones = {
            store: f"tomb_{store.lower()}_{user_id}_{now_ms}" for store in purged
        }
        receipt = DeletionAuditReceipt(
            tenant_id,
            user_id,
            purged,
            remaining,
            tombstones,
            all(count == 0 for count in remaining.values()),
            list(NOT_CHECKED),
            now_ms,
        )
        self.receipts.append(receipt)
        return receipt


def hardened_of(service: LoreService) -> LoreHardenedCore:
    return service.state["hardened"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V6_CAPABILITIES)
    service.scopes.append("privacy:admin")
    core = LoreHardenedCore(service.stream, service.now)
    service.state["hardened"] = core

    # A new, changed or restricted document can change any answer of its tenant. The gateway
    # cache holds no answer that used documents.
    document_versions: dict[str, int] = {}
    retriever = retriever_of(service)
    store_document = retriever.add_document

    def add_document(doc: KnowledgeDocument) -> None:
        store_document(doc)
        document_versions[doc.tenant_id] = document_versions.get(doc.tenant_id, 0) + 1
        core.app_cache.delete_tenant(doc.tenant_id)

    retriever.add_document = add_document

    # An answer that was started before such a change is delivered, but not stored.
    started_at: WeakKeyDictionary[ChatContextInput, int] = WeakKeyDictionary()
    base_context = service.chat_context

    def chat_context(input: ChatContextInput) -> ChatContext:
        started_at[input] = document_versions.get(input.tenant_id, 0)
        return base_context(input)

    service.chat_context = chat_context

    # v0 builds the request from the guarded prompt, so its key matches what is sent.
    def guard_input(input: ChatContextInput) -> str:
        return core.guard_text(input.prompt)

    def guard_context(context: ChatContext) -> str | None:
        injection = core.detect_prompt_injection(context.context or "")
        return injection.reason if injection.is_injection else None

    def app_key(input: ChatContextInput) -> str:
        return core.app_cache.key(
            input.tenant_id,
            groups_of(input.session),
            input.model,
            input.prompt.strip().lower(),
        )

    def cached_answer(input: ChatContextInput) -> str | None:
        return core.app_cache.get(app_key(input))

    def remember_answer(input: ChatContextInput, tokens: list[str]) -> None:
        if started_at.get(input) != document_versions.get(input.tenant_id, 0):
            return
        core.app_cache.set(
            app_key(input),
            "".join(tokens),
            owner_key(input.tenant_id, input.session.user_id),
        )

    def prepare_answer(
        response: ProviderResponse, request: ProviderRequest
    ) -> PreparedAnswer:
        sanitized = core.redact_pii("".join(response.tokens)).sanitized
        violation = core.violation_of(sanitized)
        return PreparedAnswer([] if violation else [sanitized], violation)

    service.guard_input = guard_input
    service.guard_context = guard_context
    service.cached_answer = cached_answer
    service.remember_answer = remember_answer
    service.prepare_answer = prepare_answer

    complete = service.complete

    def guarded_complete(
        request: ProviderRequest, caller: UserSession | None = None
    ) -> ProviderResponse:
        # The system text is ours; everything else may come from a user or a document.
        guarded = replace(
            request,
            messages=[
                m
                if m["role"] == "system"
                else {**m, "content": core.guard_text(m["content"])}
                for m in request.messages
            ],
        )
        # `prepare_answer` guards a chat answer, so that its stream can say why it stopped.
        # Every other reply (an agent's step, a digest, a transcript) is guarded here.
        if request.purpose != "chat":
            return core.guard_reply(complete(guarded, caller), request.purpose)
        # Only chat answers without retrieved documents are reused, and only for a user
        # with the same groups who sends the same text to the same model.
        if caller is None or request.contextual:
            return complete(guarded, caller)
        key = core.gateway_cache.key(
            request.tenant_id, groups_of(caller), request.model, guarded.messages
        )
        cached = core.gateway_cache.get(key)
        if cached is not None:
            return ProviderResponse(
                "gateway-cache",
                request.model,
                [cached],
                {"inputTokens": 0, "outputTokens": 0},
                False,
                {"cached": True},
            )
        response = complete(guarded, caller)
        core.gateway_cache.set(
            key,
            core.redact_pii("".join(response.tokens)).sanitized,
            owner_key(caller.tenant_id, caller.user_id),
        )
        return response

    service.complete = guarded_complete
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/guardrails/scan")
        async def scan(request: Request):
            try:
                require_scope(svc, "evals:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            core = hardened_of(svc)
            redaction = core.redact_pii(str(body.get("text", "")))
            injection = core.detect_prompt_injection(str(body.get("text", "")))
            return {
                "redaction": {
                    "sanitized": redaction.sanitized,
                    "piiTypes": redaction.pii_types,
                },
                "injection": {
                    "isInjection": injection.is_injection,
                    "riskScore": injection.risk_score,
                    "reason": injection.reason,
                },
            }

        @app.post("/privacy/forget")
        async def forget(request: Request):
            try:
                session = require_scope(svc, "privacy:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("userId"):
                return JSONResponse({"error": "userId is required"}, 400)
            # An administrator erases users of the own tenant only.
            receipt = hardened_of(svc).forget_this_user(
                session.tenant_id, str(body["userId"]), int(time.time() * 1000)
            )
            return receipt.as_json()

        @app.get("/privacy/receipts")
        def receipts(request: Request):
            try:
                session = require_scope(svc, "privacy:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            return {
                "receipts": [
                    r.as_json()
                    for r in hardened_of(svc).receipts
                    if r.tenant_id == session.tenant_id
                ]
            }

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_json = _P._json
