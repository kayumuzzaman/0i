# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v7 = v6 + operation of the cumulative service.

Before every provider call the service checks the tenant's provider policy and its token
quota, and sends a share of the users to a canary model with a breaker. It also adds an
eval gate for migrations, SLO checks, feedback, stored settings for flags and shadow mode,
and a retention receipt that is measured, not asserted.

`ops:admin` is a scope for the people who run the service, not for a tenant's
administrator: its routes change every tenant.
"""

from __future__ import annotations

import hashlib
import math
import sys
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(6)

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
ScopedCache = _P.ScopedCache
LoreHardenedCore = _P.LoreHardenedCore
hardened_of = _P.hardened_of
DeletionAuditReceipt = _P.DeletionAuditReceipt
PiiRedactionResult = _P.PiiRedactionResult
InjectionCheckResult = _P.InjectionCheckResult

VERSION = "v7"
V7_CAPABILITIES = [
    "ops.quotas-and-policies",
    "ops.canary-and-flags",
    "ops.shadow-and-feedback",
    "ops.zero-retention-receipts",
]


@dataclass
class TenantQuotaConfig:
    tenant_id: str
    monthly_token_quota: int
    token_rate_per_1k_usd: float
    allowed_providers: list[str]
    require_local_inference: bool
    zero_retention: bool

    @classmethod
    def from_json(cls, body: dict[str, Any]) -> TenantQuotaConfig:
        return cls(
            str(body["tenantId"]),
            int(body["monthlyTokenQuota"]),
            float(body["tokenRatePer1kUsd"]),
            list(body["allowedProviders"]),
            bool(body["requireLocalInference"]),
            bool(body["zeroRetention"]),
        )


@dataclass(frozen=True)
class CanaryConfig:
    primary_model: str
    canary_model: str
    canary_weight_percent: int
    max_consecutive_errors: int

    @classmethod
    def from_json(cls, body: dict[str, Any]) -> CanaryConfig:
        return cls(
            str(body["primaryModel"]),
            str(body["canaryModel"]),
            int(body["canaryWeightPercent"]),
            int(body["maxConsecutiveErrors"]),
        )


@dataclass(frozen=True)
class ProviderFacts:
    """What the operator knows about a provider. Its name proves nothing."""

    # Runs on our own machines, so no text leaves them.
    local: bool
    # Keeps prompts or trains on them.
    retains_data: bool


def estimate_tokens(request: ProviderRequest) -> int:
    """A rough count before the call; the provider reports the real one after it."""
    return math.ceil(sum(len(m["content"]) for m in request.messages) / 4)


def bucket_of(session: UserSession) -> int:
    """The same user always gets the same number, so a user does not switch models."""
    owner = owner_key(session.tenant_id, session.user_id)
    return int(hashlib.sha256(owner.encode()).hexdigest()[:8], 16)


class LoreOperatingCore:
    def __init__(self) -> None:
        self.providers = {"ollama_local": ProviderFacts(local=True, retains_data=False)}
        # The provider that this service calls.
        self.provider = "ollama_local"
        self.tenant_configs: dict[str, TenantQuotaConfig] = {}
        self.tenant_tokens: dict[str, int] = {}
        self.feedback: list[dict[str, Any]] = []
        self.flags: dict[str, bool] = {}
        self.canary_config: CanaryConfig | None = None
        self.shadow: dict[str, Any] | None = None
        self.consecutive_canary_errors = 0
        self.is_circuit_breaker_tripped = False

    def configure_tenant(self, config: TenantQuotaConfig) -> None:
        self.tenant_configs[config.tenant_id] = config
        self.tenant_tokens.setdefault(config.tenant_id, 0)

    def record_usage(self, tenant_id: str, tokens: int) -> dict[str, Any]:
        config = self.tenant_configs.get(tenant_id)
        if not config:
            raise ValueError(f"Unknown tenant: {tenant_id}")
        used = self.tenant_tokens.get(tenant_id, 0)

        def cost(n: int) -> float:
            return round((n / 1000) * config.token_rate_per_1k_usd, 4)

        if used + tokens > config.monthly_token_quota:
            return {
                "allowed": False,
                "tokensUsed": used,
                "remainingTokens": max(0, config.monthly_token_quota - used),
                "totalCostUsd": cost(used),
            }
        total = used + tokens
        self.tenant_tokens[tenant_id] = total
        return {
            "allowed": True,
            "tokensUsed": total,
            "remainingTokens": config.monthly_token_quota - total,
            "totalCostUsd": cost(total),
        }

    def settle_usage(self, tenant_id: str, difference: int) -> None:
        """Put the real count in place of the estimate, or take the estimate back."""
        used = self.tenant_tokens.get(tenant_id, 0)
        self.tenant_tokens[tenant_id] = used + difference

    def validate_routing(self, tenant_id: str, provider: str) -> dict[str, Any]:
        config = self.tenant_configs.get(tenant_id)
        if not config:
            return {"routeApproved": False, "reason": f"Unknown tenant: {tenant_id}"}
        if provider not in config.allowed_providers:
            return {
                "routeApproved": False,
                "reason": f"Provider {provider} not in tenant allowed whitelist [{', '.join(config.allowed_providers)}]",
            }
        facts = self.providers.get(provider)
        if not facts:
            return {"routeApproved": False, "reason": f"Unknown provider: {provider}"}
        if config.require_local_inference and not facts.local:
            return {
                "routeApproved": False,
                "reason": f"Tenant requires local/on-prem inference; hosted provider {provider} rejected",
            }
        if config.zero_retention and facts.retains_data:
            return {
                "routeApproved": False,
                "reason": f"Tenant requires zero data retention (no training use); provider {provider} retains data",
            }
        return {"routeApproved": True}

    def configure_canary(self, config: CanaryConfig) -> None:
        self.canary_config = config
        self.consecutive_canary_errors = 0
        self.is_circuit_breaker_tripped = False

    def route_model(self, routing_hash: int) -> str:
        if not self.canary_config:
            return "default"
        if self.is_circuit_breaker_tripped:
            return self.canary_config.primary_model
        if abs(routing_hash) % 100 < self.canary_config.canary_weight_percent:
            return self.canary_config.canary_model
        return self.canary_config.primary_model

    def record_canary_result(self, success: bool) -> dict[str, Any]:
        if not self.canary_config:
            return {"circuitBreakerTripped": False, "activeModel": "default"}
        if success:
            self.consecutive_canary_errors = 0
        else:
            self.consecutive_canary_errors += 1
            if (
                self.consecutive_canary_errors
                >= self.canary_config.max_consecutive_errors
            ):
                self.is_circuit_breaker_tripped = True
        active = (
            self.canary_config.primary_model
            if self.is_circuit_breaker_tripped
            else self.canary_config.canary_model
        )
        return {
            "circuitBreakerTripped": self.is_circuit_breaker_tripped,
            "activeModel": active,
        }

    def evaluate_migration_gate(
        self, baseline: list[float], candidate: list[float], min_delta: float
    ) -> dict[str, Any]:
        def mean(xs: list[float]) -> float:
            return sum(xs) / (len(xs) or 1)

        base, cand = mean(baseline), mean(candidate)
        return {
            # No scores is no evidence, whatever the two averages say.
            "canPromote": bool(baseline and candidate) and cand - base >= min_delta,
            "baselineAvg": round(base, 4),
            "candidateAvg": round(cand, 4),
            "delta": round(cand - base, 4),
        }

    def evaluate_slo_compliance(
        self,
        latencies: list[int],
        errors: int,
        total: int,
        p95_target: int,
        max_error_rate: float,
    ) -> dict[str, Any]:
        if not latencies or total == 0:
            return {"meetsSlo": True, "p95LatencyMs": 0, "errorRate": 0}
        ordered = sorted(latencies)
        index = min(max(math.ceil(0.95 * len(ordered)) - 1, 0), len(ordered) - 1)
        p95 = ordered[index]
        error_rate = errors / total
        latency_ok, error_ok = p95 <= p95_target, error_rate <= max_error_rate
        result: dict[str, Any] = {
            "meetsSlo": latency_ok and error_ok,
            "p95LatencyMs": p95,
            "errorRate": round(error_rate, 4),
        }
        if not latency_ok and not error_ok:
            result["actionRequired"] = "TRIGGER_ONCALL_CRITICAL_LATENCY_AND_ERROR_SPIKE"
        elif not latency_ok:
            result["actionRequired"] = "TRIGGER_AUTOSCALE_CAPACITY"
        elif not error_ok:
            result["actionRequired"] = "TRIGGER_INCIDENT_INVESTIGATION_ERROR_RATE"
        return result

    def set_flag(self, name: str, enabled: bool) -> None:
        self.flags[name] = enabled

    def flag(self, name: str) -> bool:
        return self.flags.get(name) is True

    def record_feedback(self, tenant_id: str, case_id: str, rating: float) -> bool:
        config = self.tenant_configs.get(tenant_id)
        if config and config.zero_retention:
            # No prompt text survives: only a pseudonymous id and a numeric rating.
            self.feedback.append(
                {
                    "tenantId": tenant_id,
                    "caseId": hashlib.sha256(case_id.encode()).hexdigest()[:16],
                    "rating": rating,
                }
            )
            return False
        self.feedback.append(
            {"tenantId": tenant_id, "caseId": case_id, "rating": rating}
        )
        return True


def ops_of(service: LoreService) -> LoreOperatingCore:
    return service.state["ops"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V7_CAPABILITIES)
    service.scopes.extend(["ops:read", "ops:admin"])
    ops = LoreOperatingCore()
    service.state["ops"] = ops

    complete = service.complete

    def operated_complete(
        request: ProviderRequest, caller: UserSession | None = None
    ) -> ProviderResponse:
        tenant_id = request.tenant_id
        policy = ops.validate_routing(tenant_id, ops.provider)
        if not policy["routeApproved"]:
            raise AccessDeniedError(403, policy["reason"])
        # Reserve before the call: two calls at once must not both take the last tokens.
        estimate = estimate_tokens(request)
        if not ops.record_usage(tenant_id, estimate)["allowed"]:
            raise AccessDeniedError(429, "monthly token quota exceeded")
        # The canary takes a share of the calls that ask for the primary model.
        canary = ops.canary_config
        model = request.model
        if caller and canary and canary.primary_model == request.model:
            model = ops.route_model(bucket_of(caller))
        on_canary = model != request.model
        try:
            response = complete(replace(request, model=model), caller)
        except Exception as error:
            # A held-back reply says what it cost; a failed call cost nothing.
            used: dict[str, int] = getattr(error, "usage", {})
            ops.settle_usage(tenant_id, sum(used.values()) - estimate)
            # A refused text says nothing about the canary model.
            if on_canary and not isinstance(error, AccessDeniedError):
                ops.record_canary_result(False)
            raise
        real = response.usage["inputTokens"] + response.usage["outputTokens"]
        ops.settle_usage(tenant_id, real - estimate)
        if on_canary:
            ops.record_canary_result(True)
        return response

    service.complete = operated_complete
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/ops/tenant")
        async def configure_tenant(request: Request):
            try:
                require_scope(svc, "ops:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            try:
                config = TenantQuotaConfig.from_json(body)
            except (KeyError, TypeError, ValueError):
                return JSONResponse({"error": "incomplete tenant configuration"}, 400)
            ops_of(svc).configure_tenant(config)
            return JSONResponse({"configured": config.tenant_id}, 201)

        def scoped_session(
            request: Request, body: dict[str, Any]
        ) -> tuple[Any, str, JSONResponse | None]:
            try:
                session = require_scope(svc, "ops:read")(request)
            except JSONResponseError as error:
                return (
                    None,
                    "",
                    JSONResponse(
                        {"error": str(error)}, error.status, headers=error.headers
                    ),
                )
            tenant = body.get("tenantId") or session.tenant_id
            try:
                svc.assert_tenant(session, tenant)
            except AccessDeniedError as error:
                return None, "", _deny(error)
            return session, tenant, None

        @app.post("/ops/usage")
        async def usage(request: Request):
            body = await _json(request)
            session, tenant, denied = scoped_session(request, body)
            if denied:
                return denied
            tokens = body.get("tokens", 0)
            # A negative number would hand the tenant its quota back.
            if not isinstance(tokens, int) or tokens < 0:
                return JSONResponse(
                    {"error": "tokens must be a whole number, 0 or more"}, 400
                )
            # With 0 tokens a caller only looks. Adding some uses up the tenant's quota.
            if tokens and "ops:admin" not in session.scopes:
                return _deny(AccessDeniedError(403, "Missing required scope: ops:admin"))
            if tenant not in ops_of(svc).tenant_configs:
                return JSONResponse({"error": f"Unknown tenant: {tenant}"}, 404)
            return ops_of(svc).record_usage(tenant, tokens)

        @app.post("/ops/route")
        async def route(request: Request):
            body = await _json(request)
            _session, tenant, denied = scoped_session(request, body)
            if denied:
                return denied
            return ops_of(svc).validate_routing(tenant, str(body.get("provider", "")))

        @app.get("/ops/retention-receipt")
        def retention(
            request: Request,
            tenantId: str | None = None,
            provider: str | None = None,
        ):
            try:
                session = require_scope(svc, "ops:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            tenant = tenantId or session.tenant_id
            if tenant != session.tenant_id:
                return JSONResponse({"error": ACCESS["denied"]}, 403)
            ops = ops_of(svc)
            provider = provider or ops.provider
            validation = ops.validate_routing(tenant, provider)
            facts = ops.providers.get(provider)
            retained = facts.retains_data if facts else True
            owner = owner_key(session.tenant_id, session.user_id)
            copies = sum(hardened_of(svc).copies_of(owner).values())
            raw_feedback = any(
                f["tenantId"] == tenant
                and (
                    config_is_zero(ops, tenant)
                    and not re16(f["caseId"])
                    or not config_is_zero(ops, tenant)
                )
                for f in ops.feedback
            )
            return {
                "tenantId": tenant,
                "provider": provider,
                "advertisedRetention": retained,
                "routeApproved": validation["routeApproved"],
                "reason": validation.get("reason"),
                "shadowEnabled": bool(ops.shadow and ops.shadow.get("enabled")),
                "feedbackStoresRawText": raw_feedback,
                "verifiedZeroCopies": copies == 0
                and validation["routeApproved"]
                and not retained,
                "userCopies": copies,
            }

        @app.post("/ops/canary")
        async def canary(request: Request):
            try:
                require_scope(svc, "ops:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            try:
                config = CanaryConfig.from_json(await _json(request))
            except (KeyError, TypeError, ValueError):
                return JSONResponse({"error": "incomplete canary configuration"}, 400)
            ops_of(svc).configure_canary(config)
            return {"circuitBreakerTripped": False}

        @app.post("/ops/canary/result")
        async def canary_result(request: Request):
            try:
                require_scope(svc, "ops:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            return ops_of(svc).record_canary_result(body.get("success") is True)

        @app.post("/ops/migrate")
        async def migrate(request: Request):
            try:
                require_scope(svc, "ops:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            return ops_of(svc).evaluate_migration_gate(
                body.get("baseline", []),
                body.get("candidate", []),
                float(body.get("minDelta", 0)),
            )

        @app.post("/ops/slo")
        async def slo(request: Request):
            try:
                require_scope(svc, "ops:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            return ops_of(svc).evaluate_slo_compliance(
                body.get("latencies", []),
                int(body.get("errors", 0)),
                int(body.get("total", 0)),
                int(body.get("p95TargetMs", 0)),
                float(body.get("maxErrorRate", 1)),
            )

        @app.post("/ops/flag")
        async def flag(request: Request):
            try:
                require_scope(svc, "ops:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("name"):
                return JSONResponse({"error": "name is required"}, 400)
            ops_of(svc).set_flag(str(body["name"]), body.get("enabled") is True)
            return {
                "name": body["name"],
                "enabled": ops_of(svc).flag(str(body["name"])),
            }

        @app.post("/ops/feedback")
        async def feedback(request: Request):
            try:
                session = require_scope(svc, "ops:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            if not body.get("caseId") or not isinstance(
                body.get("rating"), (int, float)
            ):
                return JSONResponse({"error": "caseId and rating are required"}, 400)
            raw = ops_of(svc).record_feedback(
                session.tenant_id, str(body["caseId"]), float(body["rating"])
            )
            own = [
                f for f in ops_of(svc).feedback if f["tenantId"] == session.tenant_id
            ]
            return {"rawStored": raw, "entries": len(own)}

        @app.post("/ops/shadow")
        async def shadow(request: Request):
            try:
                require_scope(svc, "ops:admin")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            ops_of(svc).shadow = {
                "enabled": body.get("enabled") is True,
                "model": body.get("model", "shadow-candidate"),
            }
            return ops_of(svc).shadow

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


def config_is_zero(ops: LoreOperatingCore, tenant_id: str) -> bool:
    config = ops.tenant_configs.get(tenant_id)
    return bool(config and config.zero_retention)


def re16(value: str) -> bool:
    import re

    return bool(re.fullmatch(r"[0-9a-f]{16}", value))


_deny = _P._deny
_json = _P._json
