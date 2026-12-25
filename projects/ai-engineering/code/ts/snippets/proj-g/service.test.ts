import { describe, expect, it } from "vitest";
import { DistilAndServeService } from "./service.ts";

// Offline: pure arithmetic on authored logits, no model and no network.
describe("Project G · distillation excerpt", () => {
  it("combines task loss and scaled KL loss into a finite number", () => {
    const service = new DistilAndServeService();
    const report = service.computeDistillationLoss([0, 1, 2], [2, 1, 0], 2);
    expect(Number.isFinite(report.loss)).toBe(true);
    expect(report.loss).toBeGreaterThanOrEqual(0);
    expect(report.scaledKlLoss).toBeGreaterThanOrEqual(0);
    expect(report.loss).toBeCloseTo(
      (1 - 0.5) * report.taskLoss + 0.5 * report.scaledKlLoss,
      10,
    );
  });

  it("keeps the task loss finite for a tiny probability", () => {
    const service = new DistilAndServeService();
    const report = service.computeDistillationLoss([10, -10], [-10, 10], 0);
    expect(Number.isFinite(report.taskLoss)).toBe(true);
    expect(report.taskLoss).toBeGreaterThan(0);
  });

  it("takes a finished request out of the batch, so step() ends", () => {
    const service = new DistilAndServeService();
    service.waitingQueue.push(
      { id: "short", prompt: "hi", maxTokens: 1 },
      { id: "long", prompt: "hi", maxTokens: 3 },
    );
    const running = [];
    let more = true;
    while (more && running.length < 10) {
      more = service.step();
      running.push(service.runningQueue.map((req) => req.id));
    }
    expect(running).toEqual([["long"], ["long"], []]);
    expect(service.completedRequests).toHaveLength(2);
  });
});
