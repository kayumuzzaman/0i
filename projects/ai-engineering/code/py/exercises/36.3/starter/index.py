"""Exercise 36.3 Starter: AI Design Doc Safety & Rollout Validator."""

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
    def audit(self, _spec: RolloutSpec) -> AuditReport:
        # TODO: Verify min_offline_eval_score >= 0.85, canary_percentage between 1 and 20, latency_circuit_breaker_ms <= 4000, and non-empty automated_rollback_trigger
        return AuditReport(
            passed=False,
            violations=["NOT_IMPLEMENTED"],
        )
