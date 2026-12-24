import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 34.3: Resumable Bulk Batch Job Scheduler", () => {
  const records: ExModule.BulkRecord[] = [
    { id: "rec-1", prompt: "Triage ticket 1", tokens: 100 },
    { id: "rec-2", prompt: "Triage ticket 2", tokens: 200 },
    { id: "rec-3", prompt: "Triage ticket 3", tokens: 300 },
    { id: "rec-4", prompt: "Triage ticket 4", tokens: 400 },
  ];

  it("processes batch jobs applying the 50% batch tier discount", async () => {
    const scheduler = new exMod.BatchScheduler(0.00001, 2, 0.5);
    const { results, checkpoint } = await scheduler.processBatch(records);

    expect(results.length).toBe(4);
    expect(checkpoint.completedIds).toEqual([
      "rec-1",
      "rec-2",
      "rec-3",
      "rec-4",
    ]);
    expect(checkpoint.tokensProcessed).toBe(1000);
    // 1000 tokens * 0.00001 * 0.5 = 0.005 USD
    expect(checkpoint.totalCostUsd).toBeCloseTo(0.005);
  });

  it("handles transient retries and records unrecoverable failures", async () => {
    const scheduler = new exMod.BatchScheduler(0.00001, 2, 0.5, {
      sleep: async () => {},
    });
    // rec-2 has 1 transient error (succeeds on retry 1)
    // rec-3 has 3 transient errors (exceeds maxRetries=2, fails)
    const errors = { "rec-2": 1, "rec-3": 3 };
    const { results, checkpoint } = await scheduler.processBatch(
      records,
      errors,
    );

    const r2 = results.find((r) => r.id === "rec-2");
    expect(r2?.status).toBe("COMPLETED");
    expect(r2?.retries).toBe(1);

    const r3 = results.find((r) => r.id === "rec-3");
    expect(r3?.status).toBe("FAILED");
    expect(checkpoint.failedIds).toContain("rec-3");
  });

  it("resumes seamlessly from existing checkpoint without reprocessing completed items", async () => {
    const scheduler = new exMod.BatchScheduler(0.00001, 2, 0.5);
    const initialCheckpoint: ExModule.BatchCheckpoint = {
      completedIds: ["rec-1", "rec-2"],
      failedIds: [],
      totalCostUsd: 0.0015,
      tokensProcessed: 300,
    };

    const { results, checkpoint } = await scheduler.processBatch(
      records,
      undefined,
      initialCheckpoint,
    );

    // Only rec-3 and rec-4 are processed
    expect(results.length).toBe(2);
    expect(results.map((r) => r.id)).toEqual(["rec-3", "rec-4"]);
    expect(checkpoint.completedIds).toEqual([
      "rec-1",
      "rec-2",
      "rec-3",
      "rec-4",
    ]);
    expect(checkpoint.tokensProcessed).toBe(1000);
    expect(checkpoint.totalCostUsd).toBeCloseTo(0.005);
  });

  it("waits before each retry: exponential backoff with full jitter", async () => {
    const waits: number[] = [];
    const scheduler = new exMod.BatchScheduler(0.00001, 3, 0.5, {
      sleep: async (ms) => {
        waits.push(ms);
      },
      random: () => 0.5,
      baseDelayMs: 100,
      maxDelayMs: 300,
    });
    const { results } = await scheduler.processBatch(records.slice(0, 1), {
      "rec-1": 9,
    });
    // Half of 100, 200 and then 400 capped at 300. No wait after the last try.
    expect(waits).toEqual([50, 100, 150]);
    expect(results[0]?.status).toBe("FAILED");
    expect(results[0]?.retries).toBe(3);
  });

  it("does not start the retry until the wait is over", async () => {
    let release = () => {};
    let finished = false;
    const scheduler = new exMod.BatchScheduler(0.00001, 2, 0.5, {
      sleep: () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    });
    const run = scheduler
      .processBatch(records.slice(0, 1), { "rec-1": 1 })
      .then((out) => {
        finished = true;
        return out;
      });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(finished).toBe(false);
    release();
    expect((await run).results[0]?.retries).toBe(1);
  });
});
