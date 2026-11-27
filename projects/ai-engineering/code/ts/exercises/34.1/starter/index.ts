/**
 * Exercise 34.1 Starter: Semantic & Exact Prompt Cache
 */

export interface CachedItem {
  prompt: string;
  embedding?: number[];
  response: string;
  tokens: number;
  costSavedUsd: number;
  timestampMs: number;
}

export function cosineSimilarity(_a: number[], _b: number[]): number {
  // TODO: compute cosine similarity
  return 0;
}

export class SemanticPromptCache {
  constructor(
    public readonly similarityThreshold: number = 0.88,
    public readonly ttlMs: number = 60_000,
  ) {}

  set(
    _prompt: string,
    _response: string,
    _tokens: number,
    _costPerToken: number,
    _embedding?: number[],
    _nowMs: number = 0,
  ): void {
    // TODO: store cached item
  }

  get(
    _prompt: string,
    _embedding?: number[],
    _nowMs: number = 0,
  ): { item: CachedItem; similarity: number; exact: boolean } | null {
    // TODO: check exact match, then semantic similarity above threshold
    return null;
  }
}
