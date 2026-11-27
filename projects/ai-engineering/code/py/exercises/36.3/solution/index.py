"""Exercise 36.3 Solution: AI Design Doc Safety & Rollout Validator."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class RolloutSpec:
    feature_id: str
    min_offline_eval_score: float
    canary_percentage: int
    latency_circuit_breaker_ms: int
    automated_rollback_trigger: str


@dataclass
class AuditReport:
    passed: bool
    violations: list[str]


class SafetyRolloutAuditor:
    def audit(self, spec: RolloutSpec) -> AuditReport:
        violations: list[str] = []

        if spec.min_offline_eval_score < 0.85:
            violations.append("minOfflineEvalScore_must_be_at_least_0.85")

        if spec.canary_percentage < 1 or spec.canary_percentage > 20:
            violations.append("canaryPercentage_must_be_between_1_and_20")

        if spec.latency_circuit_breaker_ms <= 0 or spec.latency_circuit_breaker_ms > 4000:
            violations.append("latencyCircuitBreakerMs_must_be_under_4000ms")

        if not spec.automated_rollback_trigger or len(spec.automated_rollback_trigger.strip()) == 0:
            violations.append("automatedRollbackTrigger_required")

        return AuditReport(
            passed=len(violations) == 0,
            violations=violations,
        )
