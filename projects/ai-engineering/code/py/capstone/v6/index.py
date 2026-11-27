# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v6 = v5 + guardrails, scoped caches and truthful erasure receipts."""

from __future__ import annotations

import re
import sys
import time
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

_P: Any = load_version(5)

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
STORE_NAMES = ("POSTGRES", "VECTOR_INDEX", "REDIS_CACHE")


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
    user_id: str
    purged_stores: list[str]
    remaining_copies: dict[str, int]
    tombstones: dict[str, str]
    verified_zero_copies: bool
    timestamp_ms: int

    def as_json(self) -> dict[str, Any]:
        return {
            "userId": self.user_id,
            "purgedStores": self.purged_stores,
            "remainingCopies": self.remaining_copies,
            "tombstones": self.tombstones,
            "verifiedZeroCopies": self.verified_zero_copies,
            "timestampMs": self.timestamp_ms,
        }


def cache_key(tenant_id: str, groups: list[str], query: str) -> str:
    return f"app:{tenant_id}:[{','.join(sorted(groups))}]:{query.strip().lower()}"


class ScopedCache:
    def __init__(self, prefix: str) -> None:
        self.prefix = prefix
        self.entries: dict[str, str] = {}
        self.owners: dict[str, set[str]] = {}

    def key(self, *parts: str) -> str:
        return f"{self.prefix}:{':'.join(parts)}"

    def get(self, key: str) -> str | None:
        return self.entries.get(key)

    def set(self, key: str, value: str, user_id: str | None = None) -> None:
        self.entries[key] = value
        if user_id:
            self.owners.setdefault(user_id, set()).add(key)

    def delete_user(self, user_id: str) -> int:
        keys = self.owners.pop(user_id, set())
        removed = 0
        for key in keys:
            if key in self.entries:
                del self.entries[key]
                removed += 1
        return removed

    def copies_for_user(self, user_id: str) -> int:
        return sum(1 for key in self.owners.get(user_id, set()) if key in self.entries)


class LoreHardenedCore:
    def __init__(self) -> None:
        self.app_cache = ScopedCache("app")
        self.gateway_cache = ScopedCache("gw")
        self.postgres_users: dict[str, dict[str, str]] = {}
        self.vector_chunks: dict[str, dict[str, str]] = {}
        self.receipts: list[DeletionAuditReceipt] = []
        # Test seam: a store that refuses deletion must appear in the receipt.
        self.purge_failures: set[str] = set()

    def redact_pii(self, text: str) -> PiiRedactionResult:
        out = text
        types: list[str] = []
        rules = [
            (
                "API_KEY",
                r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,})\b",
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

    def forget_this_user(self, user_id: str, now_ms: int) -> DeletionAuditReceipt:
        if "POSTGRES" not in self.purge_failures:
            self.postgres_users.pop(user_id, None)
        if "VECTOR_INDEX" not in self.purge_failures:
            for key in [
                k for k, c in self.vector_chunks.items() if c.get("ownerId") == user_id
            ]:
                del self.vector_chunks[key]
        if "REDIS_CACHE" not in self.purge_failures:
            self.app_cache.delete_user(user_id)
            self.gateway_cache.delete_user(user_id)

        # The receipt is a measurement: re-query every store before claiming success.
        remaining = {
            "POSTGRES": 1 if user_id in self.postgres_users else 0,
            "VECTOR_INDEX": sum(
                1 for c in self.vector_chunks.values() if c.get("ownerId") == user_id
            ),
            "REDIS_CACHE": self.app_cache.copies_for_user(user_id)
            + self.gateway_cache.copies_for_user(user_id),
        }
        purged = [store for store in STORE_NAMES if remaining[store] == 0]
        tombstones = {
            store: f"tomb_{store.lower()}_{user_id}_{now_ms}" for store in purged
        }
        receipt = DeletionAuditReceipt(
            user_id,
            purged,
            remaining,
            tombstones,
            all(count == 0 for count in remaining.values()),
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
    core = LoreHardenedCore()
    service.state["hardened"] = core

    def guard_input(input: ChatContextInput) -> str:
        injection = core.detect_prompt_injection(input.prompt)
        if injection.is_injection:
            raise AccessDeniedError(
                403, f"prompt injection detected: {injection.reason}"
            )
        return core.redact_pii(input.prompt).sanitized

    def guard_context(context: ChatContext) -> str | None:
        injection = core.detect_prompt_injection(context.context or "")
        return injection.reason if injection.is_injection else None

    def cached_answer(input: ChatContextInput) -> str | None:
        return core.app_cache.get(
            cache_key(input.tenant_id, input.session.access_groups, input.prompt)
        )

    def remember_answer(input: ChatContextInput, tokens: list[str]) -> None:
        core.app_cache.set(
            cache_key(input.tenant_id, input.session.access_groups, input.prompt),
            "".join(tokens),
            input.session.user_id,
        )

    service.guard_input = guard_input
    service.guard_context = guard_context
    service.cached_answer = cached_answer
    service.remember_answer = remember_answer

    def prepare_answer(
        response: ProviderResponse, request: ProviderRequest
    ) -> PreparedAnswer:
        redacted = core.redact_pii("".join(response.tokens))
        if core.detect_prompt_injection(redacted.sanitized).is_injection:
            return PreparedAnswer([], "generated answer failed output guardrails")
        if not request.contextual and service.state.get("gatewayKey"):
            core.gateway_cache.set(
                service.state["gatewayKey"],
                redacted.sanitized,
                service.state.get("gatewayUser"),
            )
        return PreparedAnswer([redacted.sanitized])

    service.prepare_answer = prepare_answer

    complete = service.complete

    def guarded_complete(request: ProviderRequest) -> ProviderResponse:
        prompt = request.messages[-1]["content"] if request.messages else ""
        key = core.gateway_cache.key(request.tenant_id, request.model, prompt)
        cached = core.gateway_cache.get(key)
        if cached and not request.contextual:
            return ProviderResponse(
                "gateway-cache",
                request.model,
                [cached],
                {"inputTokens": 0, "outputTokens": 0},
                False,
                {"cached": True},
            )
        service.state["gatewayKey"] = key
        service.state["gatewayUser"] = service.state.get("currentUserId")
        return complete(request)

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
                require_scope(svc, "privacy:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("userId"):
                return JSONResponse({"error": "userId is required"}, 400)
            receipt = hardened_of(svc).forget_this_user(
                str(body["userId"]), int(time.time() * 1000)
            )
            return receipt.as_json()

        @app.get("/privacy/receipts")
        def receipts(request: Request):
            try:
                require_scope(svc, "privacy:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            return {"receipts": [r.as_json() for r in hardened_of(svc).receipts]}

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_json = _P._json
