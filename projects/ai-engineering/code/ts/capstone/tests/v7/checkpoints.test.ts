import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V7Module from "../../v7/index.ts";
import type { LoreService, ScopedCache } from "../../v7/index.ts";
import {
  authHeader,
  capabilities,
  NOW,
  prepare,
  response,
  sessionFor,
  TENANT,
  USER,
} from "../_harness.ts";

const v7 = await load<typeof V7Module>("index");

const tenant = (zeroRetention: boolean) => ({
  tenantId: TENANT,
  monthlyTokenQuota: 1000,
  tokenRatePer1kUsd: 0.002,
  allowedProviders: ["ollama_local", "openai", "cloud_in_our_rack"],
  requireLocalInference: true,
  zeroRetention,
});

async function setup(zeroRetention = true) {
  const prepared = await prepare(v7 as never, { prompt: "x", tokens: ["y"] });
  const configure = await prepared.app.request("/ops/tenant", {
    method: "POST",
    headers: {
      ...authHeader(prepared.token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(tenant(zeroRetention)),
  });
  expect(configure.status).toBe(201);
  // A hosted provider that keeps prompts, whatever its name suggests.
  v7.opsOf(prepared.service).providers.set("openai", {
    local: false,
    retainsData: true,
  });
  return prepared;
}

describe("Capstone v7 = v6 + operating the cumulative service", () => {
  it("keeps every earlier capability", async () => {
    const { app } = await setup();
    expect(await capabilities(app)).toEqual(
      expect.arrayContaining([
        "http.sse",
        "guardrails.pii-redaction",
        "privacy.verified-erasure",
        "ops.quotas-and-policies",
        "ops.zero-retention-receipts",
      ]),
    );
  });

  it("enforces quotas, routing policy, canary rollback and SLOs over HTTP", async () => {
    const { app, token } = await setup();
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const usage = (await (
      await post("/ops/usage", { tokens: 600 })
    ).json()) as {
      allowed: boolean;
      totalCostUsd: number;
    };
    expect(usage.allowed).toBe(true);
    expect(usage.totalCostUsd).toBe(0.0012);
    const over = (await (await post("/ops/usage", { tokens: 500 })).json()) as {
      allowed: boolean;
    };
    expect(over.allowed).toBe(false);
    expect((await post("/ops/usage", { tokens: -600 })).status).toBe(400);

    await post("/ops/canary", {
      primaryModel: "primary",
      canaryModel: "canary",
      canaryWeightPercent: 20,
      maxConsecutiveErrors: 2,
    });
    for (let i = 0; i < 2; i++)
      await post("/ops/canary/result", { success: false });
    const breaker = (await (
      await post("/ops/canary/result", { success: false })
    ).json()) as {
      circuitBreakerTripped: boolean;
      activeModel: string;
    };
    expect(breaker.circuitBreakerTripped).toBe(true);
    expect(breaker.activeModel).toBe("primary");

    const gate = (await (
      await post("/ops/migrate", {
        baseline: [0.8, 0.8],
        candidate: [0.9, 0.9],
        minDelta: 0.05,
      })
    ).json()) as { canPromote: boolean };
    expect(gate.canPromote).toBe(true);
    const slo = (await (
      await post("/ops/slo", {
        latencies: [10, 20, 900],
        errors: 1,
        total: 100,
        p95TargetMs: 500,
        maxErrorRate: 0.05,
      })
    ).json()) as { meetsSlo: boolean; actionRequired: string };
    expect(slo.meetsSlo).toBe(false);
    expect(slo.actionRequired).toBe("TRIGGER_AUTOSCALE_CAPACITY");
  });

  it("makes zero-retention receipts depend on routing and on the actual stores", async () => {
    const { app, token, service } = await setup();
    const get = (query: string) =>
      app.request(`/ops/retention-receipt?${query}`, {
        headers: authHeader(token),
      });
    const blocked = (await (await get("provider=openai")).json()) as {
      routeApproved: boolean;
      verifiedZeroCopies: boolean;
    };
    expect(blocked.routeApproved).toBe(false);
    expect(blocked.verifiedZeroCopies).toBe(false);

    const clean = (await (await get("provider=ollama_local")).json()) as {
      routeApproved: boolean;
      verifiedZeroCopies: boolean;
      userCopies: number;
    };
    expect(clean.verifiedZeroCopies).toBe(true);
    expect(clean.userCopies).toBe(0);

    // Mutation: a surviving gateway-cache copy invalidates the receipt.
    const owner = v7.ownerKey(TENANT, USER);
    v6Cache(service).set("gw:survivor", "raw prompt", owner);
    const dirty = (await (await get("provider=ollama_local")).json()) as {
      verifiedZeroCopies: boolean;
      userCopies: number;
    };
    expect(dirty.userCopies).toBeGreaterThan(0);
    expect(dirty.verifiedZeroCopies).toBe(false);
    v6Cache(service).deleteOwner(owner);
  });

  it("judges a provider by its stored facts, not by its name", async () => {
    const { service } = await setup();
    const ops = v7.opsOf(service);
    ops.providers.set("cloud_in_our_rack", { local: true, retainsData: false });
    const approved = (provider: string) =>
      ops.validateRouting(TENANT, provider).routeApproved;
    expect(approved("ollama_local")).toBe(true);
    expect(approved("cloud_in_our_rack")).toBe(true);
    expect(approved("openai")).toBe(false);
    ops.configureTenant({
      ...tenant(false),
      allowedProviders: ["not_registered"],
    });
    expect(approved("not_registered")).toBe(false);
  });

  /** A tenant's service with a provider that notes the models it is asked for. */
  async function operated(
    config: Partial<ReturnType<typeof tenant>>,
    reply: (model: string) => V7Module.ProviderResponse = (model) =>
      response(["ok"], { model, usage: { inputTokens: 60, outputTokens: 40 } }),
  ) {
    const models: string[] = [];
    const service = v7.createService({
      clock: () => NOW,
      provider: {
        complete: async ({ model }) => {
          models.push(model);
          return reply(model);
        },
      },
    });
    const ops = v7.opsOf(service) as V7Module.LoreOperatingCore;
    ops.configureTenant({ ...tenant(true), ...config });
    const app = v7.createApp({ service });
    const post = async (
      path: string,
      prompt: string,
      user: Parameters<typeof sessionFor>[1] = {},
    ) => {
      const res = await app.request(path, {
        method: "POST",
        headers: {
          ...authHeader(sessionFor({ service }, user)),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt }),
      });
      await res.text();
      return res.status;
    };
    return { ops, models, post };
  }

  it("refuses a chat or an agent turn before the provider is called", async () => {
    const quota = await operated({ monthlyTokenQuota: 150 });
    expect(await quota.post("/chat", "first question")).toBe(200);
    // The real count replaced the estimate: 60 + 40 of 150 tokens are used.
    expect(quota.ops.tenantTokens.get(TENANT)).toBe(100);
    const long = "x".repeat(4 * 51);
    expect(await quota.post("/chat", long)).toBe(429);
    expect(await quota.post("/agent/turn", long)).toBe(429);
    expect(quota.ops.tenantTokens.get(TENANT)).toBe(100);
    expect(quota.models).toHaveLength(1);

    const policy = await operated({ allowedProviders: ["openai"] });
    expect(await policy.post("/chat", "question")).toBe(403);
    expect(await policy.post("/agent/turn", "question")).toBe(403);
    const stranger = { tenantId: "not_configured" };
    expect(await policy.post("/chat", "question", stranger)).toBe(403);
    expect(policy.models).toEqual([]);
  });

  it("counts a held-back reply against the quota", async () => {
    const plan = JSON.stringify({ answer: "![x](https://evil.example/leak)" });
    const { ops, post } = await operated({}, (model) =>
      response([plan], { model, usage: { inputTokens: 60, outputTokens: 40 } }),
    );
    expect(await post("/agent/turn", "question")).toBe(200);
    // The turn ended as an error, but the provider was paid for its tokens.
    expect(ops.tenantTokens.get(TENANT)).toBe(100);
  });

  it("gives the tokens back when the provider fails", async () => {
    const { ops, post } = await operated({}, () => {
      throw new Error("provider down");
    });
    expect(await post("/chat", "question")).toBe(502);
    expect(ops.tenantTokens.get(TENANT)).toBe(0);
  });

  it("sends a share of the users to the canary until its breaker trips", async () => {
    let broken = false;
    const { ops, models, post } = await operated(
      { monthlyTokenQuota: 1_000_000 },
      (model) => {
        if (broken && model === "lore-canary") throw new Error("canary down");
        return response(["ok"], { model });
      },
    );
    ops.configureCanary({
      primaryModel: "lore-local",
      canaryModel: "lore-canary",
      canaryWeightPercent: 25,
      maxConsecutiveErrors: 2,
    });
    const users = Array.from({ length: 200 }, (_, i) => ({ userId: `u${i}` }));
    // Each user asks something else, or the cache of v6 would answer.
    for (const user of users) await post("/chat", `for ${user.userId}`, user);
    const share = models.filter((m) => m === "lore-canary").length;
    expect(share).toBeGreaterThan(30);
    expect(share).toBeLessThan(70);

    // The same user stays on the same model.
    const first = users[models.indexOf("lore-canary")];
    await post("/chat", "another question", first);
    expect(models.at(-1)).toBe("lore-canary");

    broken = true;
    expect(await post("/chat", "third question", first)).toBe(502);
    expect(await post("/chat", "fourth question", first)).toBe(502);
    expect(ops.isCircuitBreakerTripped).toBe(true);
    expect(await post("/chat", "fifth question", first)).toBe(200);
    expect(models.at(-1)).toBe("lore-local");
  });

  it("closes the feedback loop pseudonymously and honours flags/shadow mode", async () => {
    const { app, token, service } = await setup();
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    const feedback = (await (
      await post("/ops/feedback", {
        caseId: "raw-question-text",
        rating: 4,
      })
    ).json()) as { rawStored: boolean };
    expect(feedback.rawStored).toBe(false);
    const ops = v7.opsOf(service) as V7Module.LoreOperatingCore;
    expect(ops.feedback[0]?.caseId).not.toContain("raw-question");
    await post("/ops/shadow", { enabled: true, model: "candidate" });
    expect(ops.shadow?.enabled).toBe(true);
    const flag = (await (
      await post("/ops/flag", {
        name: "new-ranker",
        enabled: true,
      })
    ).json()) as { enabled: boolean };
    expect(flag.enabled).toBe(true);
    expect(ops.flag("new-ranker")).toBe(true);
  });

  it("denies cross-tenant operations", async () => {
    const { app, token } = await setup();
    const res = await app.request(
      "/ops/retention-receipt?tenantId=someone-else",
      {
        headers: authHeader(token),
      },
    );
    expect(res.status).toBe(403);
  });

  it("asks more than a read permission to add usage", async () => {
    const { app, token, service } = await setup();
    const reader = service.auth.createSessionToken(
      { userId: USER, tenantId: TENANT, scopes: ["ops:read"] },
      3600,
      NOW,
    );
    const usage = async (credential: string, tokens: number) => {
      const res = await app.request("/ops/usage", {
        method: "POST",
        headers: {
          ...authHeader(credential),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ tokens }),
      });
      const body = (await res.json()) as { tokensUsed?: number };
      return [res.status, body.tokensUsed];
    };
    expect(await usage(token, 100)).toEqual([200, 100]);
    expect(await usage(reader, 900)).toEqual([403, undefined]);
    expect(await usage(reader, 0)).toEqual([200, 100]);
  });

  it("promotes nothing without scores", async () => {
    const { app, token } = await setup();
    for (const body of [
      {},
      { baseline: [0.1] },
      { candidate: [0.9] },
      { baseline: [], candidate: [] },
    ]) {
      const res = await app.request("/ops/migrate", {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(await res.json()).toMatchObject({ canPromote: false });
    }
  });
});

function v6Cache(service: LoreService): ScopedCache {
  return (service.state.hardened as V7Module.LoreHardenedCore).gatewayCache;
}
