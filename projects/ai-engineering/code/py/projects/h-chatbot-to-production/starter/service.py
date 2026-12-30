# pyright: reportMissingImports=false, reportUnknownMemberType=false, reportUnknownVariableType=false, reportUnknownArgumentType=false
"""Project H Starter: Taking the Chatbot to Production."""

from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

# Project A's reference service, imported rather than copied.
_A = Path(__file__).resolve().parents[2] / "a-chatbot" / "solution"
if str(_A) not in sys.path:
    sys.path.insert(0, str(_A))

from registry import RecordedConnections


@dataclass
class TenantPolicy:
    tenant_id: str
    allowed_providers: list[str]
    allow_retention: bool
    monthly_token_quota: int


@dataclass
class ChatRequest:
    tenant_id: str
    user_message: str
    provider: str
    model: str
    user_id: str | None = None
    # Continues this user's conversation. Without it (or a user_id) a request stands alone.
    conversation_id: str | None = None
    # The reader's groups: a cached answer is only for readers with the same ones.
    access_groups: list[str] | None = None
    simulated_confidence: float | None = None
    provider_retains_data: bool = False


@dataclass
class ChatResponse:
    reply: str
    cached: bool
    model_used: str
    prompt_tokens: int
    completion_tokens: int
    trace_id: str
    handoff_triggered: bool = False
    handoff_reason: str | None = None


@dataclass
class TraceSpan:
    trace_id: str
    span_id: str
    parent_span_id: str | None
    start_time_ms: int
    tenant_id: str
    model: str
    prompt_tokens: int
    completion_tokens: int
    duration_ms: float
    status: Literal["OK", "ERROR", "BLOCKED"]
    cached: bool
    attributes: dict[str, str | int | float | bool]


@dataclass
class EvalCase:
    """One case of the held-out set that the eval gate runs before a release."""

    case_id: str
    # The question. It is the only part of the case that is sent to the provider.
    prompt: str
    # The label. True: the reply must carry the marker. False: it must not.
    expected: bool
    marker: str


class ProductionChatbotService:
    def __init__(self, connections: Any = None) -> None:
        """The tests pass Project A connections that fail; None: replay the recordings."""
        self.connections = connections or RecordedConnections()

    def set_tenant_policy(self, _policy: TenantPolicy) -> None:
        pass

    def get_tenant_usage(self, _tenant_id: str) -> int:
        return 0

    def get_traces(self) -> list[TraceSpan]:
        return []

    def get_recorded_requests(self) -> list[dict[str, Any]]:
        """Every request that reached a provider, from the connections' own log. Given."""
        return list(self.connections.log)

    def clear_cache(self) -> None:
        pass

    def configure_canary(self, _canary_model: str, _split_percentage: int) -> None:
        pass

    def record_canary_outcome(self, _success: bool) -> None:
        # TODO: trip the breaker when more than 30% of the latest 20 calls failed, but not
        # before the tenth call.
        pass

    def is_circuit_breaker_tripped(self) -> bool:
        return False

    def set_readiness(self, _ready: bool) -> None:
        pass

    def health_check(self) -> dict[str, str]:
        return {"status": "unhealthy"}

    def readiness_check(self) -> dict[str, bool | str]:
        return {"ready": False}

    def add_eval_case(self, _case: EvalCase) -> None:
        pass

    def run_eval_gate(self, min_pass_rate: float) -> dict[str, Any]:
        # TODO: send each case's prompt to the chatbot. A case passes when the reply carries
        # the marker exactly when that was expected. A failed call or no cases is not a pass.
        return {"passed": False, "passRate": 0, "cases": 0, "minPassRate": min_pass_rate}

    def record_feedback(self, _tenant_id: str, _case_id: str, _rating: float) -> bool:
        # TODO: True when the case id was kept, False when it was replaced by a pseudonym
        # because the tenant allows no retention.
        return False

    def get_feedback(self) -> list[dict[str, Any]]:
        """The feedback so far, with the keys tenantId, caseId and rating."""
        return []

    def configure_shadow(self, _enabled: bool, _model: str) -> None:
        # TODO: refuse a model that no provider offers. While the flag "shadow" is on, this
        # model answers each request too, and the two answers are compared.
        pass

    def get_shadow_comparisons(self) -> list[dict[str, Any]]:
        """One entry per compared request: traceId, primaryTokens, shadowTokens, sameText."""
        return []

    def set_flag(self, _name: str, _enabled: bool = False) -> None:
        pass

    def flag(self, _name: str) -> bool:
        return False

    def chat(self, _req: ChatRequest) -> ChatResponse:
        # TODO: gateway policies, quotas, prompt injection checks, PII redaction, caching
        # and tracing. Every model turn goes through Project A's ChatService. It keeps one
        # conversation and resends it, so create one per tenant, user and conversation.
        return ChatResponse(
            reply="Not implemented",
            cached=False,
            model_used="none",
            prompt_tokens=0,
            completion_tokens=0,
            trace_id="tr_stub",
        )
