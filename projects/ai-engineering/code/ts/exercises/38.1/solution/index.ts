/**
 * Exercise 38.1 Solution: Zero-Downtime Dual Index Migration
 */

export interface DocVector {
  docId: string;
  v1?: number[];
  v2?: number[];
}

export class DualIndexMigrator {
  private primaryStore = new Map<string, number[]>();
  private shadowStore = new Map<string, number[]>();
  public activeModel: "v1" | "v2" = "v1";

  insert(docId: string, v1Vec?: number[], v2Vec?: number[]): void {
    if (v1Vec) this.primaryStore.set(docId, v1Vec);
    if (v2Vec) this.shadowStore.set(docId, v2Vec);
  }

  migrateBatch(batch: Array<{ docId: string; v2Vec: number[] }>): void {
    for (const item of batch) {
      this.shadowStore.set(item.docId, item.v2Vec);
    }
  }

  progress(): {
    totalDocs: number;
    shadowMigrated: number;
    percentage: number;
  } {
    const totalDocs = this.primaryStore.size;
    // Count the primary ids, not the shadow map: that may hold documents deleted since.
    const shadowMigrated = [...this.primaryStore.keys()].filter((docId) =>
      this.shadowStore.has(docId),
    ).length;
    const percentage = totalDocs > 0 ? (shadowMigrated / totalDocs) * 100 : 100;
    return { totalDocs, shadowMigrated, percentage };
  }

  promoteShadow(): void {
    const { percentage } = this.progress();
    if (percentage < 100) {
      throw new Error(
        `Cannot promote shadow index before 100% migration. Current: ${percentage.toFixed(1)}%`,
      );
    }
    this.activeModel = "v2";
  }

  search(queryVec: number[]): string[] {
    const targetStore =
      this.activeModel === "v1" ? this.primaryStore : this.shadowStore;
    // Returns docIds ordered by simulated dot product
    const scored: Array<{ docId: string; score: number }> = [];
    for (const [docId, vec] of targetStore.entries()) {
      let dot = 0;
      for (let i = 0; i < Math.min(queryVec.length, vec.length); i++) {
        dot += queryVec[i] * vec[i];
      }
      scored.push({ docId, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.docId);
  }
}
