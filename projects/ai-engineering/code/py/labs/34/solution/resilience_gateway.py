"""Lab 34 Solution: Resilience gateway over injected providers.

The gateway calls real provider functions at a typed seam, caches exact
prompts, opens a circuit breaker on thrown errors, falls back, and runs a
load test that records the outcomes of those real calls. There is no live
model endpoint offline: ScriptedProvider injects recorded outputs keyed by
prompt, so different prompts yield different responses and an unrecorded
prompt fails closed instead of receiving a canned reply.
"""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from shared.live import LiveError, LiveProvider, live_provider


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
        self._store: dict[str, CacheEntry] = {}
        self.hits = 0
        self.misses = 0
        self.total_tokens_saved = 0
        self.total_cost_saved_usd = 0.0

    def _key(self, prompt: str, tenant_id: str, access_groups: Sequence[str]) -> str:
        """Everything that changes the right answer: a cached one never crosses a tenant,
        an access scope, a model or a prompt version."""
        scope = sorted(set(access_groups))
        payload = json.dumps([prompt.strip().lower(), tenant_id, scope, self.model, self.prompt_version])
        return hashlib.sha256(payload.encode()).hexdigest()

    def get(
        self, prompt: str, tenant_id: str, access_groups: Sequence[str], now_ms: int = 0
    ) -> CacheEntry | None:
        key = self._key(prompt, tenant_id, access_groups)
        entry = self._store.get(key)
        if entry is None:
            self.misses += 1
            return None
        if now_ms - entry.timestamp_ms > self.ttl_ms:
            del self._store[key]
            self.misses += 1
            return None
        self.hits += 1
        self.total_tokens_saved += entry.tokens_saved
        self.total_cost_saved_usd += entry.cost_saved_usd
        return entry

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
        self._store[self._key(prompt, tenant_id, access_groups)] = CacheEntry(
            prompt=prompt,
            response=response,
            tokens_saved=tokens,
            cost_saved_usd=tokens * cost_per_token,
            timestamp_ms=now_ms,
        )


CircuitState = Literal["CLOSED", "OPEN", "HALF_OPEN"]


class CircuitBreaker:
    def __init__(
        self,
        failure_threshold: int = 3,
        cooldown_ms: int = 1000,
        half_open_success_threshold: int = 2,
    ) -> None:
        self.failure_threshold = failure_threshold
        self.cooldown_ms = cooldown_ms
        self.half_open_success_threshold = half_open_success_threshold
        self.state: CircuitState = "CLOSED"
        self.failure_count = 0
        self.success_count = 0
        self.last_failure_time = 0

    def can_execute(self, now_ms: int = 0) -> bool:
        if self.state == "OPEN":
            if now_ms - self.last_failure_time >= self.cooldown_ms:
                self.state = "HALF_OPEN"
                self.success_count = 0
                return True
            return False
        return True

    def record_success(self) -> None:
        if self.state == "HALF_OPEN":
            self.success_count += 1
            if self.success_count >= self.half_open_success_threshold:
                self.state = "CLOSED"
                self.failure_count = 0
        elif self.state == "CLOSED":
            self.failure_count = 0

    def record_failure(self, now_ms: int = 0) -> None:
        self.failure_count += 1
        self.last_failure_time = now_ms
        if self.state == "HALF_OPEN" or self.failure_count >= self.failure_threshold:
            self.state = "OPEN"


@dataclass
class ProviderResult:
    text: str
    tokens: int
    latency_ms: int


class ProviderError(Exception):
    """A provider call failed or had no recorded output."""


class ModelProvider:
    """The typed seam the gateway calls. `generate` raises on a real outage."""

    def __init__(self, name: str, cost_per_token: float) -> None:
        self.name = name
        self.cost_per_token = cost_per_token

    def generate(self, prompt: str) -> ProviderResult:
        raise NotImplementedError


class ScriptedProvider(ModelProvider):
    """Recorded provider behaviour: outputs keyed by prompt, failures by call."""

    def __init__(
        self,
        name: str,
        cost_per_token: float,
        responses: dict[str, ProviderResult],
        failure_calls: list[int] | None = None,
    ) -> None:
        super().__init__(name, cost_per_token)
        self.responses = responses
        self.failure_calls = set(failure_calls or [])
        self.calls = 0

    def generate(self, prompt: str) -> ProviderResult:
        self.calls += 1
        if self.calls in self.failure_calls:
            raise ProviderError(f"{self.name} outage on call {self.calls}")
        recorded = self.responses.get(prompt)
        if recorded is None:
            raise ProviderError(f"{self.name} has no recorded response for prompt")
        return recorded


class LiveModelProvider(ModelProvider):
    """A local model behind the same seam (``LIVE=1``, ``shared.live``).

    A server error or an unreachable model raises ``ProviderError``, so the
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
        try:
            result = self.live.chat([{"role": "user", "content": prompt}])
        except LiveError as error:
            raise ProviderError(f"{self.name}: {error}") from error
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
        self.breaker = CircuitBreaker(failure_threshold, cooldown_ms, 2)
        self.cache = PromptCache(cache_ttl_ms, primary.name)  # only the primary's answers are cached

    def route(self, req: GatewayRequest, now_ms: int = 0) -> GatewayResponse:
        cached = self.cache.get(req.prompt, req.tenant_id, req.access_groups, now_ms)
        if cached is not None:
            return GatewayResponse(
                request_id=req.id,
                response=cached.response,
                served_by="cache",
                from_cache=True,
                latency_ms=8,
                cost_usd=0.0,
            )

        if self.breaker.can_execute(now_ms):
            try:
                result = self.primary.generate(req.prompt)
            except ProviderError:
                self.breaker.record_failure(now_ms)
            else:
                self.breaker.record_success()
                self.cache.set(
                    req.prompt,
                    req.tenant_id,
                    req.access_groups,
                    result.text,
                    result.tokens,
                    self.primary.cost_per_token,
                    now_ms,
                )
                return GatewayResponse(
                    request_id=req.id,
                    response=result.text,
                    served_by=self.primary.name,
                    from_cache=False,
                    latency_ms=result.latency_ms,
                    cost_usd=result.tokens * self.primary.cost_per_token,
                )

        try:
            result = self.fallback.generate(req.prompt)
        except ProviderError:
            return GatewayResponse(
                request_id=req.id,
                response="Service temporarily unavailable. Please retry shortly.",
                served_by="none",
                from_cache=False,
                latency_ms=15,
                cost_usd=0.0,
                error="All providers failed",
            )
        return GatewayResponse(
            request_id=req.id,
            response=result.text,
            served_by=self.fallback.name,
            from_cache=False,
            latency_ms=result.latency_ms,
            cost_usd=result.tokens * self.fallback.cost_per_token,
        )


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
    latencies: list[int] = []
    cache_hits = 0
    primary_served = 0
    fallback_served = 0
    failed_requests = 0
    total_cost_usd = 0.0

    for i, req in enumerate(requests):
        res = gateway.route(req, start_ms + i * 50)
        latencies.append(res.latency_ms)
        total_cost_usd += res.cost_usd
        if res.from_cache:
            cache_hits += 1
        elif res.served_by == gateway.primary.name:
            primary_served += 1
        elif res.served_by == gateway.fallback.name:
            fallback_served += 1
        else:
            failed_requests += 1

    latencies.sort()
    p95_idx = min(int(len(latencies) * 0.95), len(latencies) - 1)
    p95_latency = latencies[p95_idx] if latencies else 0
    availability = (
        (len(requests) - failed_requests) / len(requests) if requests else 1.0
    )
    return LoadTestReport(
        total_requests=len(requests),
        cache_hits=cache_hits,
        primary_served=primary_served,
        fallback_served=fallback_served,
        failed_requests=failed_requests,
        p95_latency_ms=p95_latency,
        availability=availability,
        total_cost_usd=total_cost_usd,
        cost_savings_usd=gateway.cache.total_cost_saved_usd,
        slo_passed=(
            p95_latency <= slo.max_p95_latency_ms
            and availability >= slo.min_availability
        ),
    )
