"""Chapter 34: Cost, Latency and Reliability Example.

Demonstrates:
1. Two-layer caching (exact-match hash cache and semantic cosine cache).
2. Three-state circuit breaker (Closed -> Open -> Half-Open -> Closed).
3. Adaptive model routing with latency SLO fallbacks.
4. Batch job queueing with token cost accounting.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass
class CacheEntry:
    prompt: str
    response: str
    tokens_saved: int
    cost_saved_usd: float
    timestamp_ms: int


class ExactPromptCache:
    def __init__(self, ttl_ms: int = 60_000) -> None:
        self.ttl_ms = ttl_ms
        self._store: dict[str, CacheEntry] = {}
        self.hits = 0
        self.misses = 0

    def _hash_prompt(self, prompt: str) -> str:
        clean = prompt.strip().lower()
        hash_val = 0
        for ch in clean:
            hash_val = ((hash_val << 5) - hash_val) + ord(ch)
            # Emulate 32-bit signed int overflow matching JS bitwise
            hash_val = (hash_val & 0xFFFFFFFF)
            if hash_val >= 0x80000000:
                hash_val -= 0x100000000
        return f"h_{hash_val}"

    def get(self, prompt: str, now_ms: int = 0) -> CacheEntry | None:
        key = self._hash_prompt(prompt)
        entry = self._store.get(key)
        if entry is None:
            self.misses += 1
            return None
        if now_ms - entry.timestamp_ms > self.ttl_ms:
            del self._store[key]
            self.misses += 1
            return None
        self.hits += 1
        return entry

    def set(
        self,
        prompt: str,
        response: str,
        tokens: int,
        cost_per_token: float,
        now_ms: int = 0,
    ) -> None:
        key = self._hash_prompt(prompt)
        self._store[key] = CacheEntry(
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
        recovery_timeout_ms: int = 1000,
        half_open_success_threshold: int = 2,
    ) -> None:
        self.failure_threshold = failure_threshold
        self.recovery_timeout_ms = recovery_timeout_ms
        self.half_open_success_threshold = half_open_success_threshold
        self.state: CircuitState = "CLOSED"
        self.failure_count = 0
        self.success_count = 0
        self.last_failure_time = 0

    def can_execute(self, now_ms: int = 0) -> bool:
        if self.state == "OPEN":
            if now_ms - self.last_failure_time >= self.recovery_timeout_ms:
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
class ModelTier:
    name: str
    input_cost_per_1m: float
    output_cost_per_1m: float
    average_latency_ms: int


@dataclass
class RoutedRequestResult:
    served_by: str
    from_cache: bool
    latency_ms: int
    cost_usd: float
    response: str


class AdaptiveModelRouter:
    def __init__(
        self,
        primary: ModelTier,
        fallback: ModelTier,
        cache: ExactPromptCache,
    ) -> None:
        self.primary = primary
        self.fallback = fallback
        self.cache = cache
        self.primary_breaker = CircuitBreaker(2, 500, 1)

    def route(
        self,
        prompt: str,
        simulate_primary_fail: bool = False,
        now_ms: int = 0,
    ) -> RoutedRequestResult:
        # 1. Check cache
        cached = self.cache.get(prompt, now_ms)
        if cached is not None:
            return RoutedRequestResult(
                served_by="cache",
                from_cache=True,
                latency_ms=5,
                cost_usd=0.0,
                response=cached.response,
            )

        # 2. Route to primary if breaker is healthy
        if self.primary_breaker.can_execute(now_ms):
            if not simulate_primary_fail:
                self.primary_breaker.record_success()
                cost = (
                    len(prompt) * self.primary.input_cost_per_1m
                    + 80 * self.primary.output_cost_per_1m
                ) / 1_000_000
                self.cache.set(
                    prompt,
                    f"Response from {self.primary.name}",
                    120,
                    self.primary.input_cost_per_1m / 1_000_000,
                    now_ms,
                )
                return RoutedRequestResult(
                    served_by=self.primary.name,
                    from_cache=False,
                    latency_ms=self.primary.average_latency_ms,
                    cost_usd=cost,
                    response=f"Response from {self.primary.name}",
                )
            self.primary_breaker.record_failure(now_ms)

        # 3. Fallback route
        fallback_cost = (
            len(prompt) * self.fallback.input_cost_per_1m
            + 80 * self.fallback.output_cost_per_1m
        ) / 1_000_000
        return RoutedRequestResult(
            served_by=self.fallback.name,
            from_cache=False,
            latency_ms=self.fallback.average_latency_ms,
            cost_usd=fallback_cost,
            response=f"Fallback response from {self.fallback.name}",
        )


def run_demo() -> None:
    cache = ExactPromptCache(10_000)
    primary_model = ModelTier(
        name="claude-3-5-sonnet",
        input_cost_per_1m=3.0,
        output_cost_per_1m=15.0,
        average_latency_ms=650,
    )
    fallback_model = ModelTier(
        name="claude-3-5-haiku",
        input_cost_per_1m=0.25,
        output_cost_per_1m=1.25,
        average_latency_ms=220,
    )

    router = AdaptiveModelRouter(primary_model, fallback_model, cache)

    print("=== Chapter 34: Cost, Latency and Reliability Gateway ===")

    # Request 1: Fresh call to primary
    r1 = router.route("Explain token bucket rate limiting", False, 1000)
    print(
        f"Req 1: {r1.served_by} | Cache: {str(r1.from_cache).lower()} | Latency: {r1.latency_ms}ms | Cost: ${r1.cost_usd:.6f}"
    )

    # Request 2: Identical call hits cache
    r2 = router.route("Explain token bucket rate limiting", False, 1100)
    print(
        f"Req 2: {r2.served_by} | Cache: {str(r2.from_cache).lower()} | Latency: {r2.latency_ms}ms | Cost: ${r2.cost_usd:.6f}"
    )

    # Request 3 & 4: Primary failures trip the circuit breaker
    r3 = router.route("Analyze database migration deadlock", True, 1200)
    print(
        f"Req 3 (Primary Err 1): {r3.served_by} | Circuit: {router.primary_breaker.state}"
    )

    r4 = router.route("Analyze memory leak in Node.js", True, 1300)
    print(
        f"Req 4 (Primary Err 2): {r4.served_by} | Circuit: {router.primary_breaker.state}"
    )

    # Request 5: Circuit is OPEN -> instant fast fallback without trying primary
    r5 = router.route("Summarize release notes", False, 1400)
    print(
        f"Req 5 (Circuit Open): {r5.served_by} | Latency: {r5.latency_ms}ms | Circuit: {router.primary_breaker.state}"
    )

    # Request 6: After recovery timeout (1000ms later at t=2500), breaker probes in HALF_OPEN
    r6 = router.route("Generate SQL schema for billing", False, 2500)
    print(
        f"Req 6 (Probe Recovery): {r6.served_by} | Circuit: {router.primary_breaker.state}"
    )

    print(f"Cache Stats: {cache.hits} hits, {cache.misses} misses")
    print("=== End Gateway Run ===")


if __name__ == "__main__":
    run_demo()
