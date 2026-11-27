"""Tests for Lab 34: Resilience gateway, caching and circuit breakers."""

from __future__ import annotations

import math
from typing import Any

from bookrun.target import load

lab = load("resilience_gateway")


def out(text: str, tokens: int = 40, latency_ms: int = 120) -> Any:
    return lab.ProviderResult(text=text, tokens=tokens, latency_ms=latency_ms)


def test_checkpoint_1_exact_caching_ttl_and_savings() -> None:
    cache = lab.PromptCache(1000)
    cache.set("What is semantic caching?", "embeddings answer", 150, 0.00001, 100)
    hit = cache.get("What is semantic caching?", 500)
    assert hit is not None and hit.response == "embeddings answer"
    assert cache.hits == 1
    assert cache.total_tokens_saved == 150
    assert math.isclose(cache.total_cost_saved_usd, 0.0015, rel_tol=1e-5)
    assert cache.get("What is semantic caching?", 1200) is None
    assert cache.misses == 1


def test_checkpoint_2_circuit_breaker_transitions() -> None:
    breaker = lab.CircuitBreaker(3, 1000, 2)
    assert breaker.state == "CLOSED"
    breaker.record_failure(100)
    breaker.record_failure(200)
    assert breaker.state == "CLOSED"
    breaker.record_failure(300)
    assert breaker.state == "OPEN"
    assert breaker.can_execute(500) is False
    assert breaker.can_execute(1350) is True
    assert breaker.state == "HALF_OPEN"
    breaker.record_success()
    assert breaker.state == "HALF_OPEN"
    breaker.record_success()
    assert breaker.state == "CLOSED"


def test_checkpoint_3_routes_recorded_outcomes_and_checks_slo() -> None:
    primary = lab.ScriptedProvider(
        "primary-model",
        0.000015,
        {
            "Summarize doc A": out("PRIMARY summary of A", 40, 450),
            "Translate doc B": out("PRIMARY translation B", 42, 450),
            "Translate doc C": out("PRIMARY translation C", 38, 450),
        },
        [2, 3],
    )
    fallback = lab.ScriptedProvider(
        "fallback-model",
        0.000002,
        {
            "Translate doc B": out("FALLBACK translation B", 41, 120),
            "Translate doc C": out("FALLBACK translation C", 39, 120),
            "Explain concept D": out("FALLBACK concept D", 44, 120),
            "Analyze crash E": out("FALLBACK crash E", 46, 120),
            "Draft note F": out("FALLBACK note F", 43, 120),
        },
        [5],
    )
    gateway = lab.ResilienceGateway(primary, fallback, 2, 1000, 20_000)
    prompts = [
        "Summarize doc A",
        "Summarize doc A",
        "Translate doc B",
        "Translate doc C",
        "Explain concept D",
        "Analyze crash E",
        "Draft note F",
    ]
    requests = [lab.GatewayRequest(id=str(i + 1), prompt=p) for i, p in enumerate(prompts)]
    report = lab.run_load_test(
        gateway,
        requests,
        lab.GatewaySLO(max_p95_latency_ms=800, min_availability=0.8),
        1000,
    )

    assert report.total_requests == 7
    assert report.cache_hits == 1
    assert report.primary_served == 1
    assert report.fallback_served == 4
    assert report.failed_requests == 1
    assert math.isclose(report.availability, 6 / 7, rel_tol=1e-2)
    assert report.p95_latency_ms <= 450
    assert report.slo_passed is True
    assert primary.calls == 3
    assert fallback.calls == 5

    served = [gateway.route(r, 4000).response for r in requests]
    assert len(set(served)) > 3
    assert "PRIMARY summary of A" in served[0]  # cached from the loaded run
    assert "translation B" in served[2]  # recorded output, not canned


def test_mutation_unrecorded_prompt_fails_closed() -> None:
    primary = lab.ScriptedProvider("p", 0.001, {"Known prompt": out("recorded answer", 10, 100)})
    fallback = lab.ScriptedProvider("f", 0.0001, {"Known prompt": out("recorded fallback", 10, 100)})
    gateway = lab.ResilienceGateway(primary, fallback)
    result = gateway.route(lab.GatewayRequest(id="x", prompt="Never recorded"))
    assert result.served_by == "none"
    assert result.error is not None and "All providers failed" in result.error
    assert "recorded" not in result.response
