"""Project H Starter: Taking the Chatbot to Production."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal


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


class ProductionChatbotService:
    def __init__(self, connections: Any = None) -> None:
        """The tests pass Project A connections that fail; None: replay the recordings."""
        self.connections = connections

    def set_tenant_policy(self, _policy: TenantPolicy) -> None:
        pass

    def get_tenant_usage(self, _tenant_id: str) -> int:
        return 0

    def get_traces(self) -> list[TraceSpan]:
        return []

    def clear_cache(self) -> None:
        pass

    def configure_canary(self, _canary_model: str, _split_percentage: int) -> None:
        pass

    def record_canary_outcome(self, _success: bool) -> None:
        pass

    def is_circuit_breaker_tripped(self) -> bool:
        return False

    def set_readiness(self, _ready: bool) -> None:
        pass

    def health_check(self) -> dict[str, str]:
        return {"status": "unhealthy"}

    def readiness_check(self) -> dict[str, bool | str]:
        return {"ready": False}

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
