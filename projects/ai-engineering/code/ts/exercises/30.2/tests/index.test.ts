import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 30.2: Agent Trajectory Step Validation", () => {
  const allowed = ["search_docs", "get_ticket", "draft_ticket"];

  it("validates a compliant trajectory", () => {
    const steps: ExModule.StepRecord[] = [
      { step: 1, tool: "get_ticket", args: { id: "INC-1" } },
      { step: 2, tool: "search_docs", args: { q: "runbook" } },
      { step: 3, tool: "draft_ticket", args: { t: "fix" } },
    ];

    const report = exMod.validateTrajectory(steps, allowed, 5);
    expect(report.valid).toBe(true);
    expect(report.violations).toHaveLength(0);
  });

  it("detects unauthorized tools and budget limits", () => {
    const steps: ExModule.StepRecord[] = [
      { step: 1, tool: "execute_eval", args: {} },
    ];

    const report = exMod.validateTrajectory(steps, allowed, 5);
    expect(report.valid).toBe(false);
    expect(report.violations.some((v) => v.includes("Unauthorized tool"))).toBe(
      true,
    );
  });

  it("detects repetitive loops and ordering precondition violations", () => {
    const loopSteps: ExModule.StepRecord[] = [
      { step: 1, tool: "search_docs", args: { q: "same" } },
      { step: 2, tool: "search_docs", args: { q: "same" } },
      { step: 3, tool: "search_docs", args: { q: "same" } },
    ];

    const loopReport = exMod.validateTrajectory(loopSteps, allowed, 5);
    expect(loopReport.valid).toBe(false);
    expect(
      loopReport.violations.some((v) => v.includes("Repetitive loop")),
    ).toBe(true);

    const blindWriteSteps: ExModule.StepRecord[] = [
      { step: 1, tool: "draft_ticket", args: { t: "blind" } },
    ];
    const orderReport = exMod.validateTrajectory(blindWriteSteps, allowed, 5);
    expect(orderReport.valid).toBe(false);
    expect(
      orderReport.violations.some((v) => v.includes("Ordering violation")),
    ).toBe(true);
  });
});
