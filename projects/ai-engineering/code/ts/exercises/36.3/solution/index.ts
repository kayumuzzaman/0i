/**
 * Exercise 36.3 Solution: AI Design Doc Safety & Rollout Validator
 */

export interface RolloutSpec {
  featureId: string;
  minOfflineEvalScore: number;
  canaryPercentage: number;
  latencyCircuitBreakerMs: number;
  automatedRollbackTrigger: string;
}

export interface AuditReport {
  passed: boolean;
  violations: string[];
}

export class SafetyRolloutAuditor {
  audit(spec: RolloutSpec): AuditReport {
    const violations: string[] = [];

    if (spec.minOfflineEvalScore < 0.85) {
      violations.push("minOfflineEvalScore_must_be_at_least_0.85");
    }

    if (spec.canaryPercentage < 1 || spec.canaryPercentage > 20) {
      violations.push("canaryPercentage_must_be_between_1_and_20");
    }

    if (
      spec.latencyCircuitBreakerMs <= 0 ||
      spec.latencyCircuitBreakerMs > 4000
    ) {
      violations.push("latencyCircuitBreakerMs_must_be_under_4000ms");
    }

    if (
      !spec.automatedRollbackTrigger ||
      spec.automatedRollbackTrigger.trim().length === 0
    ) {
      violations.push("automatedRollbackTrigger_required");
    }

    return {
      passed: violations.length === 0,
      violations,
    };
  }
}
