/**
 * Exercise 35.2 Solution: Canary Traffic Splitter with Automated Rollback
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
  private stats: Record<string, { calls: number; errors: number }> = {};

  constructor(
    public readonly baselineVersion: string,
    public readonly candidateVersion: string,
    initialCanaryPercent: number = 10,
    public readonly maxErrorRateThreshold: number = 0.2,
    public readonly minCallsBeforeEvaluation: number = 5,
  ) {
    this.canaryPercent = initialCanaryPercent;
    this.stats[baselineVersion] = { calls: 0, errors: 0 };
    this.stats[candidateVersion] = { calls: 0, errors: 0 };
  }

  hashUserId(userId: string): number {
    let hash = 0;
    for (let i = 0; i < userId.length; i++) {
      hash = (hash << 5) - hash + userId.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % 100;
  }

  resolveVersion(userId: string): string {
    if (this.isRolledBack || this.canaryPercent <= 0) {
      return this.baselineVersion;
    }
    const bucket = this.hashUserId(userId);
    return bucket < this.canaryPercent
      ? this.candidateVersion
      : this.baselineVersion;
  }

  recordResult(version: string, success: boolean): void {
    if (!this.stats[version]) {
      this.stats[version] = { calls: 0, errors: 0 };
    }
    this.stats[version].calls += 1;
    if (!success) {
      this.stats[version].errors += 1;
    }

    if (version === this.candidateVersion && !this.isRolledBack) {
      const c = this.stats[version];
      if (c.calls >= this.minCallsBeforeEvaluation) {
        const errorRate = c.errors / c.calls;
        if (errorRate >= this.maxErrorRateThreshold) {
          this.isRolledBack = true;
          this.canaryPercent = 0;
          this.rollbackReason = `Candidate error rate ${(errorRate * 100).toFixed(1)}% exceeded threshold ${(this.maxErrorRateThreshold * 100).toFixed(1)}%`;
        }
      }
    }
  }

  getStats(version: string): VersionStats {
    const s = this.stats[version] || { calls: 0, errors: 0 };
    const rate = s.calls > 0 ? s.errors / s.calls : 0;
    return {
      calls: s.calls,
      errors: s.errors,
      errorRate: rate,
    };
  }
}
