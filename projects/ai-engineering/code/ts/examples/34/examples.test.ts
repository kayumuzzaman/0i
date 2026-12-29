import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { answerCacheKey, layoutA, layoutB, simulate } from "./caching.ts";
import { blendedCost, PRICES, requestCost } from "./cost.ts";
import { mulberry32, percentile } from "./latency.ts";
import {
  CircuitBreaker,
  callWithRetries,
  EmailService,
  retryable,
  ScriptedProvider,
  serve,
} from "./reliability.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });
const recorded = (name: string, lang: "ts" | "py") =>
  readFileSync(
    new URL(`../../../${lang}/examples/34/${name}.txt`, import.meta.url),
    "utf8",
  );

describe("Chapter 34 examples", () => {
  it("match their recordings and the Python track", () => {
    const cases: [string, string, string | undefined][] = [
      ["cost", "cost", undefined],
      ["caching-key", "caching", "key"],
      ["caching-prefix", "caching", "prefix"],
      ["latency-percentiles", "latency", "percentiles"],
      ["latency-budget", "latency", "budget"],
      ["latency-capacity", "latency", "capacity"],
      ["reliability-retry", "reliability", "retry"],
      ["reliability-breaker", "reliability", "breaker"],
      ["reliability-fallback", "reliability", "fallback"],
    ];
    for (const [txt, file, section] of cases) {
      expect(
        run([`examples/34/${file}.ts`, ...(section ? [section] : [])]),
      ).toBe(recorded(txt, "ts"));
      expect(recorded(txt, "ts")).toBe(recorded(txt, "py"));
    }
  });

  it("does not mix up the groups a,b with one group called a,b", () => {
    const q = { text: "x", tenant: "t", model: "m", promptVersion: "p" };
    expect(answerCacheKey({ ...q, groups: ["a", "b"] })).not.toBe(
      answerCacheKey({ ...q, groups: ["a,b"] }),
    );
  });

  it("prices a request from the price list", () => {
    const u = { cachedPrefix: 5000, freshInput: 1500, output: 350 };
    expect(requestCost(u, PRICES.sonnet, "none")).toBeCloseTo(0.0165, 10);
    expect(requestCost(u, PRICES.sonnet, "hit")).toBeCloseTo(0.007, 10);
    expect(requestCost(u, PRICES.sonnet, "none", true)).toBeCloseTo(
      0.00825,
      10,
    );
    expect(blendedCost(u, PRICES.sonnet, 1)).toBeCloseTo(0.007, 10);
  });

  it("keys the answer cache on scope, and prompt order decides prefix hits", () => {
    const q = {
      text: "x",
      tenant: "t",
      groups: ["a", "b"],
      model: "m",
      promptVersion: "v1",
    };
    expect(answerCacheKey(q)).toBe(
      answerCacheKey({ ...q, groups: ["b", "a"] }),
    );
    expect(answerCacheKey(q)).not.toBe(answerCacheKey({ ...q, groups: ["a"] }));
    expect(simulate(layoutA, 60, 20).hits).toBe(0);
    expect(simulate(layoutB, 60, 20).hits).toBe(19);
    expect(simulate(layoutB, 400, 20).hits).toBe(0);
  });

  it("computes nearest-rank percentiles and a repeatable generator", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    const a = mulberry32(1);
    const b = mulberry32(1);
    expect([a(), a()]).toEqual([b(), b()]);
  });

  it("retries only what is retryable, and the breaker probes once", () => {
    expect(retryable(529)).toBe(true);
    expect(retryable(400)).toBe(false);
    const log: string[] = [];
    const p = new ScriptedProvider("p", [{ status: 400, latencyMs: 10 }]);
    const policy = {
      maxAttempts: 4,
      baseMs: 500,
      capMs: 8000,
      attemptTimeoutMs: 5000,
      deadlineMs: 15000,
    };
    expect(callWithRetries(p, policy, mulberry32(1), log)).toBe(false);
    expect(p.calls).toBe(1);
    const br = new CircuitBreaker(2, 1000);
    br.failure(0);
    br.failure(10);
    expect(br.state).toBe("OPEN");
    expect(br.allow(500)).toBe(false);
    expect(br.allow(1010)).toBe(true);
    expect(br.allow(1011)).toBe(false); // only one probe in flight
  });

  it("an idempotency key makes a retried write happen once", () => {
    const mail = new EmailService();
    expect(mail.send("x", "k")).toBe(mail.send("x", "k"));
    expect(mail.sent).toBe(1);
  });

  it("gives a bad request back to the caller and leaves the breaker closed", () => {
    const breaker = new CircuitBreaker(3, 1000);
    const bad = { status: 400, latencyMs: 50 };
    const primary = new ScriptedProvider("a", [
      ...[bad, bad, bad, bad, bad],
      { status: 200, latencyMs: 700 },
    ]);
    const fallback = new ScriptedProvider("b", [
      { status: 200, latencyMs: 450 },
    ]);
    for (let t = 0; t < 5; t++) {
      expect(serve(t, breaker, primary, fallback)).toContain("400");
    }
    expect(breaker.state).toBe("CLOSED");
    expect(fallback.calls).toBe(0);
    expect(serve(6, breaker, primary, fallback)).toBe("a (700ms)");
  });
});
