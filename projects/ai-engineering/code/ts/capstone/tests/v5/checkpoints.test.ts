import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { recallAtKFromLists } from "../../../shared/metrics/index.ts";
import type * as V5Module from "../../v5/index.ts";
import { authHeader, capabilities, prepare, sessionFor } from "../_harness.ts";

const v5 = await load<typeof V5Module>("index");

describe("Capstone v5 = v4 + measured evals and traces", () => {
  it("keeps every earlier capability and adds evals", async () => {
    const { app } = await prepare(v5 as never, { prompt: "x", tokens: ["y"] });
    expect(await capabilities(app)).toEqual(
      expect.arrayContaining([
        "sandbox.process-boundary",
        "evals.shared-metrics",
        "telemetry.genai-spans",
      ]),
    );
  });

  it("computes recall with the shared metric and pass^k from trials", async () => {
    const { app, token } = await prepare(v5 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const retrieved = [["a", "b"], ["c"]];
    const relevant = [["b", "z"], ["c"]];
    const res = await app.request("/evals/run", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        retrieved,
        relevant,
        k: 2,
        claims: ["latency spike after deploy", "unrelated nonsense"],
        context: "A latency spike after the deploy was recorded.",
        trials: [
          [true, true, true],
          [true, false, true],
        ],
      }),
    });
    const body = (await res.json()) as {
      recallAtK: number;
      passAtK: number;
      faithfulness: { score: number; ungroundedClaims: string[] };
    };
    expect(body.recallAtK).toBe(recallAtKFromLists(retrieved, relevant, 2));
    expect(body.passAtK).toBe(0.5);
    expect(body.faithfulness.score).toBe(0.5);
    expect(body.faithfulness.ungroundedClaims).toEqual(["unrelated nonsense"]);
  });

  it("records a GenAI span for a real inherited chat call", async () => {
    const { app, token } = await prepare(v5 as never, {
      prompt: "status",
      tokens: ["one", "two"],
    });
    const chat = await app.request("/chat", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "status" }),
    });
    expect(chat.status).toBe(200);
    await chat.text();
    const spans = await app.request("/telemetry?traceId=tr_0", {
      headers: authHeader(token),
    });
    const body = (await spans.json()) as {
      spans: Array<{ attributes: Record<string, unknown>; durationMs: number }>;
    };
    expect(body.spans).toHaveLength(1);
    expect(body.spans[0]?.attributes["gen_ai.operation.name"]).toBe("chat");
    expect(body.spans[0]?.attributes["gen_ai.usage.output_tokens"]).toBe(2);
    expect(body.spans[0]?.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("records a span for every call, also for one that fails, and shows a tenant its own", async () => {
    const prepared = await prepare(v5 as never, {
      prompt: "status",
      tokens: ["ok"],
    });
    const { app, token } = prepared;
    const chat = async (prompt: string) => {
      const res = await app.request("/chat", {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      await res.text();
      return res.status;
    };
    // There is no recording for the third prompt, so the provider throws.
    expect(await chat("status")).toBe(200);
    expect(await chat("status")).toBe(200);
    expect(await chat("no recording")).toBe(502);

    const spansOf = async (credential: string) => {
      const res = await app.request("/telemetry", {
        headers: authHeader(credential),
      });
      return ((await res.json()) as { spans: V5Module.TraceSpan[] }).spans;
    };
    const spans = await spansOf(token);
    expect(spans.map((s) => s.traceId)).toEqual(["tr_0", "tr_1", "tr_2"]);
    expect(spans.map((s) => s.attributes["error.type"])).toEqual([
      undefined,
      undefined,
      "ProviderFixtureMissingError",
    ]);
    const stranger = sessionFor(prepared, { tenantId: "team_other" });
    expect(await spansOf(stranger)).toEqual([]);
  });

  it("does not call a claim with a wrong number grounded", () => {
    const context =
      "The ingestion queue batch size is capped at 200 records per worker thread.";
    const wrong = "The batch size is 500 records.";
    const right = "The batch size is 200 records.";
    const result = new v5.LoreEvalSuite().faithfulness([wrong, right], context);
    expect(result).toEqual({ score: 0.5, ungroundedClaims: [wrong] });
  });

  it("reports a drop as drift and an improvement as a negative one", () => {
    const telemetry = new v5.LoreTelemetryCollector();
    const drop = telemetry.drift(0.8, [0.6, 0.6]);
    expect(drop.hasDrift).toBe(true);
    expect(drop.driftPercentage).toBeCloseTo(0.25);
    const better = telemetry.drift(0.8, [0.95]);
    expect(better.hasDrift).toBe(false);
    expect(better.driftPercentage).toBeCloseTo(-0.1875);
  });

  it("detects drift and denies metrics without the eval scope", async () => {
    const { app, token } = await prepare(v5 as never, {
      prompt: "x",
      tokens: ["y"],
      scopes: ["chat:read", "events:read"],
    });
    const drift = await app.request(
      "/evals/drift?baseline=0.8&recent=0.6,0.6",
      {
        headers: authHeader(token),
      },
    );
    expect(drift.status).toBe(403);
    const full = await prepare(v5 as never, { prompt: "x", tokens: ["y"] });
    const ok = await full.app.request(
      "/evals/drift?baseline=0.8&recent=0.6,0.6",
      {
        headers: authHeader(full.token),
      },
    );
    const body = (await ok.json()) as {
      hasDrift: boolean;
      driftPercentage: number;
    };
    expect(body.hasDrift).toBe(true);
    expect(body.driftPercentage).toBeCloseTo(0.25);
  });

  it("answers a bad number in the drift address with 400", async () => {
    const { app, token } = await prepare(v5 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    for (const query of [
      "recent=abc",
      "recent=0.5,nan",
      "baseline=0.8&recent=0.6,inf",
      "baseline=x",
      "baseline=",
      "baseline=0x1",
      "recent=1_0",
      "recent=0.5,%20,0.6",
    ]) {
      const res = await app.request(`/evals/drift?${query}`, {
        headers: authHeader(token),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain(
        "numbers",
      );
    }
  });
});
