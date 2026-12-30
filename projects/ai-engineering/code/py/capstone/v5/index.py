# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false
"""Lore Capstone v5 = v4 + shared metrics, pass^k and GenAI trace spans."""

from __future__ import annotations

import itertools
import math
import re
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from shared.metrics import meanReciprocalRank, recallAtKFromLists

_CAPSTONE = Path(__file__).resolve().parent.parent
if str(_CAPSTONE) not in sys.path:
    sys.path.insert(0, str(_CAPSTONE))
from prev import load_version

_P: Any = load_version(4)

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

VERSION = "v5"
# A plain decimal number. `float` alone also reads "1_0" and " 1 ".
DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?", re.IGNORECASE)
V5_CAPABILITIES = [
    "evals.shared-metrics",
    "evals.pass-at-k",
    "telemetry.genai-spans",
    "telemetry.drift",
]


@dataclass(frozen=True)
class FaithfulnessResult:
    score: float
    ungrounded_claims: list[str]


@dataclass
class TraceSpan:
    trace_id: str
    span_id: str
    name: str
    attributes: dict[str, Any]
    duration_ms: float
    # Whose call this was: GET /telemetry shows a tenant only its own spans.
    tenant_id: str
    start_time_ms: float = field(default=0)
    parent_id: str | None = None


class LoreEvalSuite:
    def recall_at_k(
        self, retrieved: list[list[str]], relevant: list[list[str]], k: int
    ) -> float:
        if not retrieved or len(retrieved) != len(relevant):
            return 0.0
        return recallAtKFromLists(retrieved, relevant, k)

    def mrr(self, ranked: list[dict[str, list[str]]]) -> float:
        return meanReciprocalRank(ranked)

    def pass_at_k(self, trials_per_case: list[list[bool]]) -> float:
        if not trials_per_case:
            return 0.0
        successes = sum(1 for trials in trials_per_case if trials and all(trials))
        return successes / len(trials_per_case)

    def faithfulness(self, claims: list[str], context: str) -> FaithfulnessResult:
        if not claims:
            return FaithfulnessResult(1.0, [])
        lower = context.lower()
        numbers_in_context = re.findall(r"\b\d+\b", context)
        ungrounded: list[str] = []
        for claim in claims:
            # "500 records" is not grounded in a text that says 200, however similar it is.
            numbers = re.findall(r"\b\d+\b", claim)
            if not all(n in numbers_in_context for n in numbers):
                ungrounded.append(claim)
                continue
            words = [
                w
                for w in re.sub(r"[^a-z0-9 ]", "", claim.lower()).split()
                if len(w) > 3
            ]
            if words and sum(1 for w in words if w in lower) / len(words) < 0.6:
                ungrounded.append(claim)
        return FaithfulnessResult(
            (len(claims) - len(ungrounded)) / len(claims), ungrounded
        )

    def pass_rate(self, trials: list[bool]) -> float:
        return sum(1 for t in trials if t) / len(trials) if trials else 0.0


class LoreTelemetryCollector:
    def __init__(self) -> None:
        self.spans: list[TraceSpan] = []
        self.counter = 0

    def record(
        self,
        trace_id: str,
        name: str,
        attributes: dict[str, Any],
        duration_ms: float,
        tenant_id: str,
        parent_id: str | None = None,
    ) -> TraceSpan:
        import time

        self.counter += 1
        span = TraceSpan(
            trace_id,
            f"sp_{self.counter}",
            name,
            attributes,
            duration_ms,
            tenant_id,
            time.time() * 1000 - duration_ms,
            parent_id,
        )
        self.spans.append(span)
        return span

    def for_trace(self, trace_id: str) -> list[TraceSpan]:
        return [s for s in self.spans if s.trace_id == trace_id]

    def for_tenant(self, tenant_id: str) -> list[TraceSpan]:
        return [s for s in self.spans if s.tenant_id == tenant_id]

    def drift(
        self, baseline: float, recent: list[float], threshold: float = 0.15
    ) -> dict[str, Any]:
        """`driftPercentage` is the drop below the baseline as a fraction of it.

        It is negative when the metric got better, and an improvement is never drift.
        """
        if not recent:
            return {
                "hasDrift": False,
                "baseline": baseline,
                "currentMean": baseline,
                "delta": 0.0,
                "driftPercentage": 0.0,
            }
        current = sum(recent) / len(recent)
        delta = baseline - current
        percentage = delta / baseline if baseline > 0 else 0.0
        return {
            "hasDrift": percentage >= threshold,
            "baseline": baseline,
            "currentMean": current,
            "delta": delta,
            "driftPercentage": percentage,
        }


def eval_suite_of(service: LoreService) -> LoreEvalSuite:
    return service.state["evals"]


def telemetry_of(service: LoreService) -> LoreTelemetryCollector:
    return service.state["telemetry"]


def create_service(**options: Any) -> LoreService:
    service = _P.create_service(**options)
    service.capabilities.extend(V5_CAPABILITIES)
    service.scopes.extend(["evals:read", "telemetry:read"])
    telemetry = LoreTelemetryCollector()
    service.state["evals"] = LoreEvalSuite()
    service.state["telemetry"] = telemetry

    complete = service.complete
    trace_numbers = itertools.count()

    def recorded_complete(
        request: ProviderRequest, caller: UserSession | None = None
    ) -> ProviderResponse:
        import time

        trace_id = f"tr_{next(trace_numbers)}"
        started = time.perf_counter()

        def record(outcome: dict[str, Any]) -> None:
            # OpenTelemetry's GenAI span name is "{operation} {model}". Lore's own
            # fields go under lore.*, not into the gen_ai namespace.
            telemetry.record(
                trace_id,
                f"chat {request.model}",
                {
                    "gen_ai.operation.name": "chat",
                    "gen_ai.request.model": request.model,
                    "lore.request.purpose": request.purpose,
                    **outcome,
                },
                (time.perf_counter() - started) * 1000,
                request.tenant_id,
            )

        try:
            response = complete(request, caller)
        except Exception as error:
            # A call that failed is the one you will look for, so it gets a span as well.
            record({"error.type": type(error).__name__})
            raise
        record(
            {
                "gen_ai.provider.name": response.provider,
                "gen_ai.response.model": response.model,
                "gen_ai.usage.input_tokens": response.usage["inputTokens"],
                "gen_ai.usage.output_tokens": response.usage["outputTokens"],
                "lore.data_retention": "retained"
                if response.retained
                else "zero-retention",
            }
        )
        return response

    service.complete = recorded_complete
    return service


def create_app(
    service: LoreService,
    extend: Callable[[FastAPI, LoreService], None] | None = None,
) -> FastAPI:
    def extend_routes(app: FastAPI, svc: LoreService) -> None:
        @app.post("/evals/run")
        async def run_evals(request: Request):
            try:
                require_scope(svc, "evals:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            body = await _json(request)
            suite = eval_suite_of(svc)
            faithful = suite.faithfulness(
                body.get("claims", []), body.get("context", "")
            )
            return {
                "recallAtK": suite.recall_at_k(
                    body.get("retrieved", []),
                    body.get("relevant", []),
                    body.get("k", 3),
                ),
                "faithfulness": {
                    "score": faithful.score,
                    "ungroundedClaims": faithful.ungrounded_claims,
                },
                "passAtK": suite.pass_at_k(body.get("trials", [])),
            }

        @app.get("/evals/drift")
        def drift(request: Request, baseline: str = "0", recent: str = ""):
            try:
                require_scope(svc, "evals:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            written = [baseline, *(v for v in recent.split(",") if v)]
            numbers = [float(v) if DECIMAL.fullmatch(v) else math.nan for v in written]
            if not all(math.isfinite(v) for v in numbers):
                return JSONResponse({"error": "baseline and recent must be numbers"}, 400)
            base, *values = numbers
            return telemetry_of(svc).drift(base, values)

        @app.get("/telemetry")
        def telemetry(request: Request, traceId: str | None = None):
            try:
                session = require_scope(svc, "telemetry:read")(request)
            except JSONResponseError as error:
                return JSONResponse(
                    {"error": str(error)}, error.status, headers=error.headers
                )
            own = telemetry_of(svc).for_tenant(session.tenant_id)
            spans = [s for s in own if s.trace_id == traceId] if traceId else own
            return {
                "spans": [
                    {
                        "traceId": s.trace_id,
                        "tenantId": s.tenant_id,
                        "spanId": s.span_id,
                        "parentId": s.parent_id,
                        "name": s.name,
                        "attributes": s.attributes,
                        "startTimeMs": s.start_time_ms,
                        "durationMs": s.duration_ms,
                    }
                    for s in spans
                ]
            }

        if extend:
            extend(app, svc)

    return _P.create_app(service, extend_routes)


_json = _P._json
_deny = _P._deny
