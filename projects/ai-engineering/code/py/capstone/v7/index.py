# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v7 = v6 + quotas, policy, canary, flags, shadow mode and receipts."""

from __future__ import annotations

import hashlib
import math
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

_P: Any = load_version(6)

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


class LoreOperatingCore:
    def __init__(self) -> None:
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

    def validate_routing(
        self, tenant_id: str, provider: str, provider_retains_data: bool = False
    ) -> dict[str, Any]:
        config = self.tenant_configs.get(tenant_id)
        if not config:
            return {"routeApproved": False, "reason": f"Unknown tenant: {tenant_id}"}
        if provider not in config.allowed_providers:
            return {
                "routeApproved": False,
                "reason": f"Provider {provider} not in tenant allowed whitelist [{', '.join(config.allowed_providers)}]",
            }
        if config.require_local_inference and "cloud" in provider:
            return {
                "routeApproved": False,
                "reason": f"Tenant requires local/on-prem inference; cloud provider {provider} rejected",
            }
        if config.zero_retention and provider_retains_data:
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
            "canPromote": cand - base >= min_delta,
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
    service.state["ops"] = LoreOperatingCore()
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
            if not body.get("tenantId"):
                return JSONResponse({"error": "tenantId is required"}, 400)
            config = TenantQuotaConfig.from_json(body)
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
            _session, tenant, denied = scoped_session(request, body)
            if denied:
                return denied
            return ops_of(svc).record_usage(tenant, int(body.get("tokens", 0)))

        @app.post("/ops/route")
        async def route(request: Request):
            body = await _json(request)
            _session, tenant, denied = scoped_session(request, body)
            if denied:
                return denied
            return ops_of(svc).validate_routing(
                tenant, str(body.get("provider", "")), bool(body.get("retained", False))
            )

        @app.get("/ops/retention-receipt")
        def retention(
            request: Request,
            tenantId: str | None = None,
            provider: str = "ollama_local",
            retained: bool = False,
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
            validation = ops.validate_routing(tenant, provider, retained)
            core = hardened_of(svc)
            copies = (
                core.app_cache.copies_for_user(session.user_id)
                + core.gateway_cache.copies_for_user(session.user_id)
                + (1 if session.user_id in core.postgres_users else 0)
                + sum(
                    1
                    for c in core.vector_chunks.values()
                    if c.get("ownerId") == session.user_id
                )
            )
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
            ops_of(svc).configure_canary(CanaryConfig.from_json(await _json(request)))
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
            return {"rawStored": raw, "entries": len(ops_of(svc).feedback)}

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
