/**
 * Exercise 35.2 Starter: Canary Traffic Splitter with Automated Rollback
 */

export interface VersionStats {
  calls: number;
  errors: number;
  errorRate: number;
}

export class CanaryTrafficSplitter {
  public canaryPercent: number;
  public isRolledBack = false;
  public rollbackReason: string | null = null;

  constructor(
    public readonly baselineVersion: string,
    public readonly candidateVersion: string,
    initialCanaryPercent: number = 10,
    public readonly maxErrorRateThreshold: number = 0.2,
    public readonly minCallsBeforeEvaluation: number = 5,
  ) {
    this.canaryPercent = initialCanaryPercent;
  }

  hashUserId(_userId: string): number {
    // TODO: Hash userId to deterministic bucket 0..99
    return 0;
  }

  resolveVersion(_userId: string): string {
    // TODO: Return candidate or baseline based on bucket, or baseline if rolled back
    return "";
  }

  recordResult(_version: string, _success: boolean): void {
    // TODO: Record outcome, check if candidate error rate exceeds threshold, and rollback
  }

  getStats(_version: string): VersionStats {
    // TODO: Return call count, error count, and error rate
    return { calls: 0, errors: 0, errorRate: 0 };
  }
}
