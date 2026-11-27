import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { recallAtKFromLists } from "../../../shared/metrics/index.ts";
import type * as V5Module from "../../v5/index.ts";
import { authHeader, capabilities, prepare } from "../_harness.ts";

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
});
