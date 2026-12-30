import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/resilience_gateway.ts";

const labMod = await load<typeof LabModule>("resilience_gateway");

const out = (
  text: string,
  tokens = 40,
  latencyMs = 120,
): LabModule.ProviderResult => ({
  text,
  tokens,
  latencyMs,
});

describe("Lab 34: Resilience gateway, caching and circuit breakers", () => {
  it("Checkpoint 1: exact caching, TTL eviction and savings accounting", () => {
    const cache = new labMod.PromptCache(1000);
    cache.set(
      "What is semantic caching?",
      "t1",
      ["eng"],
      "embeddings answer",
      150,
      0.00001,
      100,
    );
    const hit = cache.get("What is semantic caching?", "t1", ["eng"], 500);
    expect(hit?.response).toBe("embeddings answer");
    expect(cache.hits).toBe(1);
    expect(cache.totalTokensSaved).toBe(150);
    expect(cache.totalCostSavedUsd).toBeCloseTo(0.0015);
    expect(
      cache.get("What is semantic caching?", "t1", ["eng"], 1200),
    ).toBeNull();
    expect(cache.misses).toBe(1);
  });

  it("Checkpoint 2: CLOSED -> OPEN -> HALF_OPEN -> CLOSED transitions", () => {
    const breaker = new labMod.CircuitBreaker(3, 1000, 2);
    expect(breaker.state).toBe("CLOSED");
    breaker.recordFailure(100);
    breaker.recordFailure(200);
    expect(breaker.state).toBe("CLOSED");
    breaker.recordFailure(300);
    expect(breaker.state).toBe("OPEN");
    expect(breaker.canExecute(500)).toBe(false);
    expect(breaker.canExecute(1350)).toBe(true);
    expect(breaker.state).toBe("HALF_OPEN");
    breaker.recordSuccess();
    expect(breaker.state).toBe("HALF_OPEN");
    breaker.recordSuccess();
    expect(breaker.state).toBe("CLOSED");
  });

  it("Checkpoint 3: routes recorded provider outcomes and checks the SLO", () => {
    const primary = new labMod.ScriptedProvider(
      "primary-model",
      0.000015,
      {
        "Summarize doc A": out("PRIMARY summary of A", 40, 450),
        "Translate doc B": out("PRIMARY translation B", 42, 450),
        "Translate doc C": out("PRIMARY translation C", 38, 450),
      },
      [2, 3],
    );
    const fallback = new labMod.ScriptedProvider(
      "fallback-model",
      0.000002,
      {
        "Translate doc B": out("FALLBACK translation B", 41, 120),
        "Translate doc C": out("FALLBACK translation C", 39, 120),
        "Explain concept D": out("FALLBACK concept D", 44, 120),
        "Analyze crash E": out("FALLBACK crash E", 46, 120),
        "Draft note F": out("FALLBACK note F", 43, 120),
      },
      [5],
    );
    const gateway = new labMod.ResilienceGateway(
      primary,
      fallback,
      2,
      1000,
      20_000,
    );
    const prompts = [
      "Summarize doc A",
      "Summarize doc A",
      "Translate doc B",
      "Translate doc C",
      "Explain concept D",
      "Analyze crash E",
      "Draft note F",
    ];
    const requests = prompts.map((prompt, i) => ({
      id: String(i + 1),
      prompt,
      tenantId: "t1",
      accessGroups: ["eng"],
    }));
    const report = labMod.runLoadTest(
      gateway,
      requests,
      { maxP95LatencyMs: 800, minAvailability: 0.8 },
      1000,
    );

    expect(report.totalRequests).toBe(7);
    expect(report.cacheHits).toBe(1);
    expect(report.primaryServed).toBe(1);
    expect(report.fallbackServed).toBe(4);
    expect(report.failedRequests).toBe(1);
    expect(report.availability).toBeCloseTo(6 / 7, 2);
    expect(report.p95LatencyMs).toBeLessThanOrEqual(450);
    expect(report.sloPassed).toBe(true);
    expect(primary.calls).toBe(3); // the breaker stopped calling it
    expect(fallback.calls).toBe(5);

    // Different prompts produced genuinely different recorded outputs.
    const served = requests.map((r) => gateway.route(r, 4000).response);
    expect(new Set(served).size).toBeGreaterThan(3);
    expect(served[0]).toContain("PRIMARY summary of A"); // cached from the loaded run
    expect(served[2]).toContain("translation B"); // recorded output, not canned
  });

  it("Mutation: an unrecorded prompt fails closed instead of getting a canned reply", () => {
    const primary = new labMod.ScriptedProvider("p", 0.001, {
      "Known prompt": out("recorded answer", 10, 100),
    });
    const fallback = new labMod.ScriptedProvider("f", 0.0001, {
      "Known prompt": out("recorded fallback", 10, 100),
    });
    const gateway = new labMod.ResilienceGateway(primary, fallback);
    const result = gateway.route({
      id: "x",
      prompt: "Never recorded",
      tenantId: "t1",
      accessGroups: ["eng"],
    });
    expect(result.servedBy).toBe("none");
    expect(result.error).toMatch(/All providers failed/);
    expect(result.response).not.toContain("recorded");
  });

  it("Checkpoint 1: keys on tenant, access scope and the whole prompt", () => {
    const cache = new labMod.PromptCache();
    cache.set("Q4 bonus plan?", "t1", ["hr", "staff"], "HR answer", 10, 0.001);
    const get = (tenant: string, groups: string[]) =>
      cache.get(" q4 BONUS plan? ", tenant, groups)?.response;
    expect(get("t1", ["staff", "hr"])).toBe("HR answer");
    expect(get("t1", ["staff"])).toBeUndefined();
    expect(get("t2", ["hr", "staff"])).toBeUndefined();
    // These two strings collide in a 32-bit multiply-by-31 hash.
    cache.set("az", "t1", [], "answer for az", 10, 0.001);
    expect(cache.get("b[", "t1", [])).toBeNull();
    // Another model or another prompt version is another answer.
    cache.promptVersion = "v2";
    expect(get("t1", ["hr", "staff"])).toBeUndefined();
    cache.promptVersion = "v1";
    expect(get("t1", ["hr", "staff"])).toBe("HR answer");
    cache.model = "another-model";
    expect(get("t1", ["hr", "staff"])).toBeUndefined();
  });

  it("Checkpoint 3: does not serve one scope's cached answer to another", () => {
    const provider = new labMod.ScriptedProvider("p", 0.001, {
      "Bonus plan?": out("recorded answer"),
    });
    const gateway = new labMod.ResilienceGateway(provider, provider);
    const ask = (accessGroups: string[]) =>
      gateway.route({
        id: "1",
        prompt: "Bonus plan?",
        tenantId: "t1",
        accessGroups,
      });
    expect(ask(["hr"]).fromCache).toBe(false);
    expect(ask(["staff"]).fromCache).toBe(false);
    expect(ask(["hr"]).fromCache).toBe(true);
    expect(gateway.cache.model).toBe("p");
  });
});
