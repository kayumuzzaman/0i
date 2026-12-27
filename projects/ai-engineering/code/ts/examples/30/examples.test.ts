import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  type AgentTrial,
  computePassMetrics,
  evaluateTrajectory,
} from "./agent_eval.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 30: Agent Evaluation Examples", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("agent_eval.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/30/agent_eval.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/30/agent_eval.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  const trial: AgentTrial = {
    trialId: "t-1",
    goal: "Resolve issue",
    steps: [
      { stepIndex: 1, tool: "get_ticket", args: {}, output: "ok", tokens: 200 },
      {
        stepIndex: 2,
        tool: "draft_ticket",
        args: {},
        output: "done",
        tokens: 300,
      },
    ],
    finalAnswer: "Resolved",
    goalAchieved: true,
    totalTokens: 500,
  };

  it("evaluates trajectory fidelity and efficiency", () => {
    const res = evaluateTrajectory(
      trial,
      ["get_ticket", "draft_ticket"],
      2,
      1000,
    );
    expect(res.outcomeSuccess).toBe(true);
    expect(res.toolCallFidelity).toBe(1.0);
    expect(res.stepEfficiency).toBe(1.0);
    expect(res.budgetAdherent).toBe(true);
    expect(res.overallScore).toBe(1.0);
  });

  it("penalizes unauthorized tool invocations in trajectory", () => {
    const badTrial = {
      ...trial,
      steps: [
        { stepIndex: 1, tool: "rm_rf", args: {}, output: "", tokens: 100 },
      ],
    };
    const res = evaluateTrajectory(
      badTrial,
      ["get_ticket", "draft_ticket"],
      2,
      1000,
    );
    expect(res.toolCallFidelity).toBe(0.0);
    expect(res.overallScore).toBeLessThan(0.8);
  });

  it("computes pass@k and pass^k reliability metrics", () => {
    const outcomes = [true, true, true, true, false]; // 80% pass rate
    const metrics = computePassMetrics(outcomes, 5);

    expect(metrics.passAtK).toBeGreaterThan(0.99); // >= 99% best of 5
    expect(metrics.passPowerK).toBeCloseTo(0.33, 1); // ~33% predicted if attempts are independent
    expect(metrics.measuredPassPowerK).toBe(0); // but these five did not all pass
  });

  it("measures pass^k only when there are at least k trials", () => {
    expect(
      computePassMetrics([true, true, true, true, true], 5).measuredPassPowerK,
    ).toBe(1);
    expect(
      computePassMetrics([true, true, true, false, true, true], 5)
        .measuredPassPowerK,
    ).toBeCloseTo(1 / 6, 2);
    expect(computePassMetrics([true, true], 5).measuredPassPowerK).toBeNull();
  });
});
