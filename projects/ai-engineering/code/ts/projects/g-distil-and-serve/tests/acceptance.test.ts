import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ServiceModule from "../solution/service.ts";

const serviceMod = await load<typeof ServiceModule>("service");

describe("Project G Acceptance Tests: Distilling and Serving", () => {
  it("test_distillation_pipeline_training: verifies distillation loss calculation and student weight convergence", () => {
    const service = new serviceMod.DistilAndServeService({
      vocabSize: 4,
      hiddenDim: 4,
    });

    // 1. Loss calculation validation
    const studentLogits = [1.2, -0.5, 2.1, 0.4];
    const teacherLogits = [2.0, -1.0, 3.5, 0.1];
    const target = 2;
    const lossRes = service.computeDistillationLoss(
      studentLogits,
      teacherLogits,
      target,
      2.0,
      0.5,
    );

    expect(lossRes.loss).toBeGreaterThan(0);
    expect(lossRes.taskLoss).toBeGreaterThan(0);
    expect(lossRes.klLoss).toBeGreaterThanOrEqual(0);
    expect(lossRes.scaledKlLoss).toBeGreaterThanOrEqual(0);

    // 2. Distillation training with student weight convergence across steps
    const dataset = [
      { input: [0], target: 0, teacherLogits: [3.5, 0.1, 0.1, 0.1] },
      { input: [1], target: 1, teacherLogits: [0.1, 3.5, 0.1, 0.1] },
      { input: [2], target: 2, teacherLogits: [0.1, 0.1, 3.5, 0.1] },
      { input: [3], target: 3, teacherLogits: [0.1, 0.1, 0.1, 3.5] },
    ];

    const trainRes = service.trainStudent(dataset, 30, 0.5, 2.0, 0.5);
    expect(trainRes.steps).toBe(30);
    expect(trainRes.lossHistory.length).toBe(30);
    expect(trainRes.finalLoss).toBeLessThan(trainRes.initialLoss * 0.7);
    expect(trainRes.converged).toBe(true);
  });

  it("test_serves_distilled_model_endpoint: receives prompt, executes prefill & decode, returns output", () => {
    const service = new serviceMod.DistilAndServeService({
      vocabSize: 16,
      hiddenDim: 8,
      totalBlocks: 16,
      blockSize: 4,
    });

    const result = service.serveRequest(
      "Distill knowledge into small edge model",
      8,
    );

    expect(result.tokensGenerated).toBe(8);
    expect(result.tokens.length).toBe(8);
    expect(typeof result.text).toBe("string");
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.blocksUsed).toBeGreaterThan(0);
    expect(result.ttftMs).toBeLessThan(50);
    expect(result.tpotMs).toBeGreaterThan(0);
    // Blocks must be freed back to pool on request completion
    expect(service.blockManager.allocatedBlocksCount).toBe(0);
  });

  it("test_continuous_batching_concurrency: schedules multiple overlapping requests without starvation or exceeding blocks", () => {
    // Constrained capacity: 8 total blocks of 4 tokens each (32 tokens max pool)
    const service = new serviceMod.DistilAndServeService({
      totalBlocks: 8,
      blockSize: 4,
    });

    const requests = [
      { id: "req_alpha", prompt: "Distillation training", maxTokens: 6 },
      { id: "req_beta", prompt: "Continuous batching decode", maxTokens: 5 },
      {
        id: "req_gamma",
        prompt: "Paged KV cache block scheduler",
        maxTokens: 6,
      },
      {
        id: "req_delta",
        prompt: "Measure latency and TTFT metrics",
        maxTokens: 4,
      },
    ];

    for (const req of requests) {
      service.addRequest(req);
    }

    // Step scheduler to completion and monitor memory bounds at every iteration
    while (service.step()) {
      expect(service.blockManager.allocatedBlocksCount).toBeLessThanOrEqual(8);
    }

    // All requests must complete without starvation
    expect(service.completedRequests.length).toBe(4);
    for (const completed of service.completedRequests) {
      expect(completed.tokensGenerated).toBeGreaterThan(0);
    }

    // Verify continuous batching concurrency: multiple requests were active together
    const multiActiveSteps = service.executionHistory.filter(
      (h) => h.runningCount > 1,
    );
    expect(multiActiveSteps.length).toBeGreaterThan(0);

    // All blocks safely returned
    expect(service.blockManager.allocatedBlocksCount).toBe(0);
  });

  it("test_continuous_batching_concurrency: a tight pool evicts the youngest request and refuses one that can never fit", () => {
    // Two requests that each need the whole pool of 3 blocks before they end.
    const service = new serviceMod.DistilAndServeService({
      totalBlocks: 3,
      blockSize: 4,
    });
    service.addRequest({ id: "older", prompt: [1], maxTokens: 11 });
    service.addRequest({ id: "younger", prompt: [2], maxTokens: 11 });
    const results = service.processAll();
    // The younger request gives its blocks back, so the older one always moves on.
    expect(results.map((r) => r.id)).toEqual(["older", "younger"]);
    expect(results.map((r) => r.tokensGenerated)).toEqual([11, 11]);
    expect(service.blockManager.allocatedBlocksCount).toBe(0);

    // A request that does not fit in the whole pool would wait for ever, so it is refused.
    expect(() =>
      service.addRequest({ id: "too-big", prompt: [1], maxTokens: 12 }),
    ).toThrow("3 blocks");
    expect(service.processAll()).toHaveLength(2);
  });

  it("test_tracks_ttft_and_throughput: validates TTFT under 50ms and computes tokens/sec throughput", () => {
    const service = new serviceMod.DistilAndServeService();

    const benchmarkBatch = [
      { id: "bench_1", prompt: "Compute token prompt 1", maxTokens: 5 },
      { id: "bench_2", prompt: "Compute token prompt 2", maxTokens: 5 },
      { id: "bench_3", prompt: "Compute token prompt 3", maxTokens: 5 },
    ];

    const result = service.benchmark(benchmarkBatch);

    expect(result.completedRequests).toBe(3);
    expect(result.totalTokens).toBe(15);
    expect(result.throughputTokensPerSec).toBeGreaterThan(0);
    expect(result.meanTtftMs).toBeLessThan(50);
    expect(result.meanTpotMs).toBeGreaterThan(0);

    for (const req of result.requests) {
      expect(req.ttftMs).toBeLessThan(50);
      expect(req.tpotMs).toBeGreaterThan(0);
      expect(req.tokensGenerated).toBe(5);
    }

    // TTFT includes the computation of the first token. With one token that is nearly the
    // whole latency, also for a model that is slow because it is large.
    const large = new serviceMod.DistilAndServeService({
      vocabSize: 4000,
      hiddenDim: 500,
    });
    const single = large.serveRequest("one", 1);
    expect(single.ttftMs).toBeGreaterThan(single.totalLatencyMs / 2);
  });

  it("test_training_tracking_and_recorded_provider: pins teacher responses and records real runs", () => {
    const inputs = [[0], [1], [2], [3]];
    const targets = [0, 1, 2, 3];
    const recorded = inputs.map((input, i) => ({
      request: input.join(","),
      logits: Array.from({ length: 4 }, (_, v) => (v === i ? 3.5 : 0.1)),
    }));
    const provider = new serviceMod.RecordedTeacherProvider(
      "teacher-kestrel-2026-11-01",
      recorded,
    );
    const tracker = new serviceMod.ExperimentTracker();
    const service = new serviceMod.DistilAndServeService({
      vocabSize: 4,
      hiddenDim: 4,
    });

    const { train, run } = serviceMod.trainWithTracking(
      service,
      inputs,
      targets,
      provider,
      tracker,
      30,
      0.5,
    );
    expect(train.converged).toBe(true);
    expect(tracker.getRuns().length).toBe(1);
    expect(tracker.getRun(run.runId)).toEqual(run);
    expect(run.config.teacherRevision).toBe("teacher-kestrel-2026-11-01");
    expect(run.artifactHash).toMatch(/^[0-9a-f]{16}$/);
    // The fingerprint must reflect the trained weights, not be a constant.
    const untrained = new serviceMod.DistilAndServeService({
      vocabSize: 4,
      hiddenDim: 4,
    });
    expect(run.artifactHash).not.toBe(untrained.artifactHash());
    expect(run.finalLoss).toBeLessThan(run.initialLoss);

    // The same pinned teacher and config reproduce the exact artifact.
    const service2 = new serviceMod.DistilAndServeService({
      vocabSize: 4,
      hiddenDim: 4,
    });
    const again = serviceMod.trainWithTracking(
      service2,
      inputs,
      targets,
      provider,
      new serviceMod.ExperimentTracker(),
      30,
      0.5,
    );
    expect(again.run.artifactHash).toBe(run.artifactHash);

    // An unrecorded request fails at the seam: no live provider fallback.
    expect(() => provider.complete([9])).toThrow(
      /No recorded teacher response/,
    );
  });
});
