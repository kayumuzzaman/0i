"""Lab 34 Starter: Resilience gateway over injected providers.

Complete the TODO sections to pass all checkpoints.
"""

from __future__ import annotations

import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from shared.live import LiveProvider, live_provider


@dataclass
class CacheEntry:
    prompt: str
    response: str
    tokens_saved: int
    cost_saved_usd: float
    timestamp_ms: int


class PromptCache:
    def __init__(
        self,
        ttl_ms: int = 30_000,
        model: str = "",
        prompt_version: str = "v1",
    ) -> None:
        self.ttl_ms = ttl_ms
        self.model = model
        self.prompt_version = prompt_version
        self.hits = 0
        self.misses = 0
        self.total_tokens_saved = 0
        self.total_cost_saved_usd = 0.0

    def get(
        self, prompt: str, tenant_id: str, access_groups: Sequence[str], now_ms: int = 0
    ) -> CacheEntry | None:
        # TODO: key on a SHA-256 of (normalized prompt, tenant, sorted access
        # groups, self.model, self.prompt_version), evict expired entries,
        # account for savings.
        raise NotImplementedError

    def set(
        self,
        prompt: str,
        tenant_id: str,
        access_groups: Sequence[str],
        response: str,
        tokens: int,
        cost_per_token: float,
        now_ms: int = 0,
    ) -> None:
        # TODO: store an entry with a timestamp.
        raise NotImplementedError


CircuitState = Literal["CLOSED", "OPEN", "HALF_OPEN"]


class CircuitBreaker:
    def __init__(
        self,
        failure_threshold: int = 3,
        cooldown_ms: int = 1000,
        half_open_success_threshold: int = 2,
    ) -> None:
        self.state: CircuitState = "CLOSED"

    def can_execute(self, now_ms: int = 0) -> bool:
        # TODO: OPEN -> HALF_OPEN after cooldown; block while OPEN.
        raise NotImplementedError

    def record_success(self) -> None:
        raise NotImplementedError

    def record_failure(self, now_ms: int = 0) -> None:
        raise NotImplementedError


@dataclass
class ProviderResult:
    text: str
    tokens: int
    latency_ms: int


class ModelProvider:
    def __init__(self, name: str, cost_per_token: float) -> None:
        self.name = name
        self.cost_per_token = cost_per_token

    def generate(self, prompt: str) -> ProviderResult:
        raise NotImplementedError


class ScriptedProvider(ModelProvider):
    def __init__(
        self,
        name: str,
        cost_per_token: float,
        responses: dict[str, ProviderResult],
        failure_calls: list[int] | None = None,
    ) -> None:
        super().__init__(name, cost_per_token)
        self.responses = responses
        self.failure_calls = failure_calls or []
        self.calls = 0

    def generate(self, prompt: str) -> ProviderResult:
        # TODO: script failures and prompt-keyed recorded outputs.
        raise NotImplementedError


class LiveModelProvider(ModelProvider):
    """A local model behind the same seam (``LIVE=1``, ``shared.live``).

    A server error or an unreachable model raises ``LiveError``, so the
    breaker and the fallback react to a real outage, and the latency is the
    measured wall time of the call.
    """

    def __init__(self, name: str, cost_per_token: float, live: LiveProvider) -> None:
        super().__init__(name, cost_per_token)
        self.live = live
        self.calls = 0

    def generate(self, prompt: str) -> ProviderResult:
        self.calls += 1
        started = time.monotonic()
        # A LiveError (server error, model unreachable) propagates as the outage.
        result = self.live.chat([{"role": "user", "content": prompt}])
        usage = result["usage"]
        return ProviderResult(
            text=result["text"],
            tokens=usage["inputTokens"] + usage["outputTokens"],
            latency_ms=int((time.monotonic() - started) * 1000),
        )


def model_provider_from_env(recorded: ModelProvider) -> ModelProvider:
    """Offline: ``recorded``, unchanged. With ``LIVE=1``: a local model, same name and price."""
    live = live_provider()
    return recorded if live is None else LiveModelProvider(recorded.name, recorded.cost_per_token, live)

@dataclass
class GatewayRequest:
    id: str
    prompt: str
    tenant_id: str
    access_groups: list[str]


@dataclass
class GatewayResponse:
    request_id: str
    response: str
    served_by: str
    from_cache: bool
    latency_ms: int
    cost_usd: float
    error: str | None = None


class ResilienceGateway:
    def __init__(
        self,
        primary: ModelProvider,
        fallback: ModelProvider,
        failure_threshold: int = 3,
        cooldown_ms: int = 1000,
        cache_ttl_ms: int = 30_000,
    ) -> None:
        self.primary = primary
        self.fallback = fallback

    def route(self, req: GatewayRequest, now_ms: int = 0) -> GatewayResponse:
        # TODO: cache, primary with breaker, fallback, graceful degradation.
        raise NotImplementedError


@dataclass
class GatewaySLO:
    max_p95_latency_ms: int
    min_availability: float


@dataclass
class LoadTestReport:
    total_requests: int
    cache_hits: int
    primary_served: int
    fallback_served: int
    failed_requests: int
    p95_latency_ms: int
    availability: float
    total_cost_usd: float
    cost_savings_usd: float
    slo_passed: bool


def run_load_test(
    gateway: ResilienceGateway,
    requests: list[GatewayRequest],
    slo: GatewaySLO,
    start_ms: int = 1000,
) -> LoadTestReport:
    # TODO: drive real calls through the gateway and aggregate outcomes.
    raise NotImplementedError
