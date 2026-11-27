/**
 * Exercise 36.3 Starter: AI Design Doc Safety & Rollout Validator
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
  audit(_spec: RolloutSpec): AuditReport {
    // TODO: Verify minOfflineEvalScore >= 0.85, canaryPercentage between 1 and 20, latencyCircuitBreakerMs <= 4000, and non-empty automatedRollbackTrigger
    return {
      passed: false,
      violations: ["NOT_IMPLEMENTED"],
    };
  }
}
