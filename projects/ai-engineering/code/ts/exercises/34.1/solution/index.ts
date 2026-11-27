/**
 * Exercise 34.1 Solution: Semantic & Exact Prompt Cache
 */

export interface CachedItem {
  prompt: string;
  embedding?: number[];
  response: string;
  tokens: number;
  costSavedUsd: number;
  timestampMs: number;
  tenantId: string;
  aclScope: string;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export class SemanticPromptCache {
  private items: CachedItem[] = [];

  constructor(
    public readonly similarityThreshold: number = 0.88,
    public readonly ttlMs: number = 60_000,
  ) {}

  set(
    prompt: string,
    response: string,
    tokens: number,
    costPerToken: number,
    embedding?: number[],
    nowMs: number = 0,
    tenantId: string = "",
    aclScope: string = "",
  ): void {
    this.items.push({
      prompt,
      embedding,
      response,
      tokens,
      costSavedUsd: tokens * costPerToken,
      timestampMs: nowMs,
      tenantId,
      aclScope,
    });
  }

  get(
    prompt: string,
    embedding?: number[],
    nowMs: number = 0,
    tenantId: string = "",
    aclScope: string = "",
  ): { item: CachedItem; similarity: number; exact: boolean } | null {
    const cleanPrompt = prompt.trim().toLowerCase();

    // 1. Check exact match first
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (nowMs - item.timestampMs > this.ttlMs) continue;
      if (item.tenantId !== tenantId || item.aclScope !== aclScope) continue;
      if (item.prompt.trim().toLowerCase() === cleanPrompt) {
        return { item, similarity: 1.0, exact: true };
      }
    }

    // 2. Check semantic similarity if embedding provided
    if (embedding && embedding.length > 0) {
      let bestItem: CachedItem | null = null;
      let highestSim = -1;

      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i];
        if (nowMs - item.timestampMs > this.ttlMs) continue;
        if (item.tenantId !== tenantId || item.aclScope !== aclScope) continue;
        if (!item.embedding) continue;

        const sim = cosineSimilarity(embedding, item.embedding);
        if (sim >= this.similarityThreshold && sim > highestSim) {
          highestSim = sim;
          bestItem = item;
        }
      }

      if (bestItem && highestSim >= this.similarityThreshold) {
        return { item: bestItem, similarity: highestSim, exact: false };
      }
    }

    return null;
  }
}
