import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 34.1: Semantic and Exact Prompt Cache", () => {
  it("computes cosine similarity accurately", () => {
    const v1 = [1, 0, 0];
    const v2 = [1, 0, 0];
    const v3 = [0, 1, 0];
    expect(exMod.cosineSimilarity(v1, v2)).toBeCloseTo(1.0);
    expect(exMod.cosineSimilarity(v1, v3)).toBeCloseTo(0.0);
  });

  it("retrieves exact match with highest priority", () => {
    const cache = new exMod.SemanticPromptCache(0.85, 10_000);
    cache.set(
      "What is rate limiting?",
      "Rate limiting restricts request frequency.",
      80,
      0.00001,
      [0.9, 0.1, 0.0],
      100,
    );

    const result = cache.get("What is rate limiting?", [0.1, 0.9, 0.0], 200);
    expect(result).not.toBeNull();
    expect(result?.exact).toBe(true);
    expect(result?.similarity).toBe(1.0);
    expect(result?.item.response).toContain("Rate limiting restricts");
  });

  it("retrieves semantically similar prompt above threshold", () => {
    const cache = new exMod.SemanticPromptCache(0.85, 10_000);
    cache.set(
      "How do I cancel my subscription?",
      "Go to settings and click billing.",
      100,
      0.00001,
      [0.8, 0.6, 0.0],
      100,
    );

    // Similar vector: cos_sim([0.8, 0.58, 0.0], [0.8, 0.6, 0.0]) ~ 0.999
    const hit = cache.get(
      "I want to terminate my account plan",
      [0.8, 0.58, 0.0],
      300,
    );
    expect(hit).not.toBeNull();
    expect(hit?.exact).toBe(false);
    expect(hit?.similarity).toBeGreaterThan(0.95);
    expect(hit?.item.response).toContain("settings and click billing");

    // Dissimilar vector
    const miss = cache.get("What is python syntax?", [0.0, 0.0, 1.0], 300);
    expect(miss).toBeNull();
  });

  it("enforces TTL expiration", () => {
    const cache = new exMod.SemanticPromptCache(0.85, 500);
    cache.set("Hello", "Hi!", 20, 0.00001, [1, 0, 0], 1000);
    expect(cache.get("Hello", undefined, 1400)).not.toBeNull();
    expect(cache.get("Hello", undefined, 1600)).toBeNull();
  });

  it("scopes cached answers by tenant and ACL", () => {
    const cache = new exMod.SemanticPromptCache();
    cache.set(
      "What is our Q3 revenue?",
      "10m",
      100,
      0.01,
      undefined,
      0,
      "tenant-a",
      "finance",
    );
    expect(
      cache.get("What is our Q3 revenue?", undefined, 0, "tenant-b", "finance"),
    ).toBeNull();
    expect(
      cache.get("What is our Q3 revenue?", undefined, 0, "tenant-a", "public"),
    ).toBeNull();
    const hit = cache.get(
      "What is our Q3 revenue?",
      undefined,
      0,
      "tenant-a",
      "finance",
    );
    expect(hit?.item.response).toBe("10m");
  });
});
