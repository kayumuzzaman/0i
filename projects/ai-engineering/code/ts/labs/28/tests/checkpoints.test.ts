import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/scheduler.ts";

const labMod = await load<typeof LabModule>("scheduler");

describe("Lab 28: Batched Inference Scheduler", () => {
  it("Checkpoint 1: dynamically schedules continuous batching iterations enforcing token budgets", () => {
    // maxBatchTokens = 48
    const scheduler = new labMod.BatchedInferenceScheduler(16, 64, 48);

    scheduler.addRequest({
      id: "req_a",
      promptTokens: 32,
      maxNewTokens: 2,
      arrivalTimestamp: 0,
    });
    scheduler.addRequest({
      id: "req_b",
      promptTokens: 16,
      maxNewTokens: 1,
      arrivalTimestamp: 0,
    });
    scheduler.addRequest({
      id: "req_c",
      promptTokens: 48,
      maxNewTokens: 2,
      arrivalTimestamp: 0,
    });

    // Step 1: req_a (32) + req_b (16) = 48 fits exactly in token budget. req_c (48) must wait.
    const res1 = scheduler.step(10);
    expect(res1.scheduledPrefills).toEqual(["req_a", "req_b"]);
    expect(res1.scheduledDecodes).toEqual([]);
    expect(scheduler.getRequestPhase("req_a")).toBe("DECODE");
    expect(scheduler.getRequestPhase("req_b")).toBe("DECODE");
    expect(scheduler.getRequestPhase("req_c")).toBe("WAITING");

    // Step 2: req_a (1 decode token) + req_b (1 decode token) = 2 tokens.
    // Remaining budget = 46. req_c needs 48, so it cannot prefill yet.
    // req_b completes its 1 max token.
    const res2 = scheduler.step(20);
    expect(res2.scheduledDecodes).toEqual(["req_a", "req_b"]);
    expect(res2.completed).toEqual(["req_b"]);
    expect(scheduler.getRequestPhase("req_b")).toBe("COMPLETED");

    // Step 3: req_a generates 2nd decode token and completes.
    const res3 = scheduler.step(30);
    expect(res3.scheduledDecodes).toEqual(["req_a"]);
    expect(res3.completed).toEqual(["req_a"]);
    expect(scheduler.getRequestPhase("req_a")).toBe("COMPLETED");

    // Step 4: Now req_c has the entire 48 token budget available and prefills.
    const res4 = scheduler.step(40);
    expect(res4.scheduledPrefills).toEqual(["req_c"]);
    expect(scheduler.getRequestPhase("req_c")).toBe("DECODE");
  });

  it("Checkpoint 2: manages PagedAttention logical-to-physical block tables and releases on completion", () => {
    // 5 physical blocks total, block_size = 16
    const scheduler = new labMod.BatchedInferenceScheduler(16, 5, 64);
    expect(scheduler.getFreeBlockCount()).toBe(5);

    scheduler.addRequest({
      id: "req_1",
      promptTokens: 32, // needs 2 blocks
      maxNewTokens: 2,
      arrivalTimestamp: 0,
    });
    scheduler.addRequest({
      id: "req_2",
      promptTokens: 16, // needs 1 block
      maxNewTokens: 1,
      arrivalTimestamp: 0,
    });

    // Step 1: Prefill both requests
    scheduler.step(10);
    expect(scheduler.getBlockTable("req_1")).toEqual([0, 1]);
    expect(scheduler.getBlockTable("req_2")).toEqual([2]);
    expect(scheduler.getFreeBlockCount()).toBe(2);

    // Step 2: Decode step
    // req_1 goes from 32 tokens to 33 tokens -> needs a 3rd block (block 3 allocated)
    // req_2 goes from 16 to 17 tokens -> needs a 2nd block (block 4 allocated), then completes (maxNewTokens = 1), so blocks [2, 4] are freed!
    const res = scheduler.step(20);
    expect(res.completed).toEqual(["req_2"]);

    // req_1 now has 3 blocks allocated: [0, 1, 3]
    expect(scheduler.getBlockTable("req_1")).toEqual([0, 1, 3]);

    // Free blocks should contain the released blocks [2, 4]
    expect(scheduler.getFreeBlockCount()).toBe(2);

    // Step 3: req_1 decodes token 34 and completes
    scheduler.step(30);
    expect(scheduler.getRequestPhase("req_1")).toBe("COMPLETED");

    // All 5 physical blocks must now be back in the free pool
    expect(scheduler.getFreeBlockCount()).toBe(5);
  });

  it("Checkpoint 3: tracks TTFT, TPOT, and throughput metrics across request lifecycles", () => {
    const scheduler = new labMod.BatchedInferenceScheduler(16, 64, 128);

    scheduler.addRequest({
      id: "req_alpha",
      promptTokens: 16,
      maxNewTokens: 3,
      arrivalTimestamp: 0,
    });
    scheduler.addRequest({
      id: "req_beta",
      promptTokens: 16,
      maxNewTokens: 2,
      arrivalTimestamp: 10,
    });

    // t=20: Prefill both
    // req_alpha TTFT = 20 - 0 = 20ms
    // req_beta TTFT = 20 - 10 = 10ms
    scheduler.step(20);

    // t=30: Decode iteration 1
    scheduler.step(30);

    // t=40: Decode iteration 2 (req_beta finishes: firstToken=20, completion=40, decodeTokens=2 -> TPOT = (40-20)/(2-1) = 20ms)
    scheduler.step(40);

    // t=50: Decode iteration 3 (req_alpha finishes: firstToken=20, completion=50, decodeTokens=3 -> TPOT = (50-20)/(3-1) = 15ms)
    scheduler.step(50);

    const completed = scheduler.getCompletedRequests();
    expect(completed.length).toBe(2);

    const alphaRecord = completed.find((r) => r.id === "req_alpha");
    if (!alphaRecord) throw new Error("req_alpha is missing from completions");
    expect(alphaRecord.ttft).toBe(20);
    expect(alphaRecord.tpot).toBe(15);

    const betaRecord = completed.find((r) => r.id === "req_beta");
    if (!betaRecord) throw new Error("req_beta is missing from completions");
    expect(betaRecord.ttft).toBe(10);
    expect(betaRecord.tpot).toBe(20);

    const metrics = scheduler.getEngineMetrics();
    expect(metrics.meanTtft).toBe(15);
    expect(metrics.meanTpot).toBe(17.5);
    expect(metrics.throughput).toBeGreaterThan(0);
  });

  it("Checkpoint 4: serves requests over a real loopback HTTP seam with computed metrics", async () => {
    const server = new labMod.LocalInferenceServer(16, 64, 128);
    const port = await server.listen();
    expect(port).toBeGreaterThan(0);

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect(health.status).toBe(200);
    expect((await health.json()).status).toBe("ok");

    const requests = [
      { id: "srv_a", promptTokens: 16, maxNewTokens: 3, arrivalTimestamp: 0 },
      { id: "srv_b", promptTokens: 16, maxNewTokens: 2, arrivalTimestamp: 0 },
    ];
    const res = await fetch(`http://127.0.0.1:${port}/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requests }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as LabModule.ServeResponse;
    expect(data.completed.length).toBe(2);
    expect(data.metrics.meanTtft).toBeGreaterThan(0);
    expect(data.metrics.meanTpot).toBeGreaterThan(0);
    expect(data.metrics.throughput).toBeGreaterThan(0);
    expect(data.metrics.freeBlocks).toBe(64);

    const missing = await fetch(`http://127.0.0.1:${port}/nope`);
    expect(missing.status).toBe(404);
    await server.close();
  });

  it("Checkpoint 5: the seam dispatcher is deterministic and driven by request data", () => {
    const requests = [
      { id: "d_a", promptTokens: 16, maxNewTokens: 3, arrivalTimestamp: 0 },
      { id: "d_b", promptTokens: 32, maxNewTokens: 1, arrivalTimestamp: 0 },
    ];
    const one = new labMod.LocalInferenceServer(16, 64, 128).handle(
      "POST",
      "/generate",
      { requests },
    );
    const two = new labMod.LocalInferenceServer(16, 64, 128).handle(
      "POST",
      "/generate",
      { requests },
    );
    expect(one).toEqual(two);

    const bad = new labMod.LocalInferenceServer().handle(
      "POST",
      "/generate",
      {},
    );
    expect(bad.status).toBe(400);
  });
});
