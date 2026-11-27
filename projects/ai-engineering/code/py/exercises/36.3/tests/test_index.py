"""Tests for Exercise 36.3: AI Design Doc Safety & Rollout Validator."""

from bookrun.target import load

ex = load("index")


def test_approves_valid_specification() -> None:
    auditor = ex.SafetyRolloutAuditor()
    res = auditor.audit(
        ex.RolloutSpec(
            feature_id="feat_kestrel_v7",
            min_offline_eval_score=0.91,
            canary_percentage=5,
            latency_circuit_breaker_ms=2500,
            automated_rollback_trigger="error_rate > 0.02 over 5m window",
        )
    )
    assert res.passed is True
    assert len(res.violations) == 0


def test_flags_violating_specifications() -> None:
    auditor = ex.SafetyRolloutAuditor()
    res = auditor.audit(
        ex.RolloutSpec(
            feature_id="feat_unsafe_agent",
            min_offline_eval_score=0.78,
            canary_percentage=50,
            latency_circuit_breaker_ms=8000,
            automated_rollback_trigger="",
        )
    )
    assert res.passed is False
    assert "minOfflineEvalScore_must_be_at_least_0.85" in res.violations
    assert "canaryPercentage_must_be_between_1_and_20" in res.violations
    assert "latencyCircuitBreakerMs_must_be_under_4000ms" in res.violations
    assert "automatedRollbackTrigger_required" in res.violations
