import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V7Module from "../../v7/index.ts";
import type { LoreService, ScopedCache } from "../../v7/index.ts";
import {
  authHeader,
  capabilities,
  prepare,
  TENANT,
  USER,
} from "../_harness.ts";

const v7 = await load<typeof V7Module>("index");

const tenant = (zeroRetention: boolean) => ({
  tenantId: TENANT,
  monthlyTokenQuota: 1000,
  tokenRatePer1kUsd: 0.002,
  allowedProviders: ["ollama_local"],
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

    const route = (await (
      await post("/ops/route", {
        provider: "ollama_local",
        retained: true,
      })
    ).json()) as { routeApproved: boolean };
    expect(route.routeApproved).toBe(false);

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
    const blocked = (await (
      await get("provider=ollama_local&retained=true")
    ).json()) as {
      routeApproved: boolean;
      verifiedZeroCopies: boolean;
    };
    expect(blocked.routeApproved).toBe(false);
    expect(blocked.verifiedZeroCopies).toBe(false);

    const clean = (await (
      await get("provider=ollama_local&retained=false")
    ).json()) as {
      routeApproved: boolean;
      verifiedZeroCopies: boolean;
      userCopies: number;
    };
    expect(clean.verifiedZeroCopies).toBe(true);
    expect(clean.userCopies).toBe(0);

    // Mutation: a surviving gateway-cache copy invalidates the receipt.
    v6Cache(service).set("gw:survivor", "raw prompt", USER);
    const dirty = (await (
      await get("provider=ollama_local&retained=false")
    ).json()) as {
      verifiedZeroCopies: boolean;
      userCopies: number;
    };
    expect(dirty.userCopies).toBeGreaterThan(0);
    expect(dirty.verifiedZeroCopies).toBe(false);
    v6Cache(service).deleteUser(USER);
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
});

function v6Cache(service: LoreService): ScopedCache {
  return (service.state.hardened as V7Module.LoreHardenedCore).gatewayCache;
}
