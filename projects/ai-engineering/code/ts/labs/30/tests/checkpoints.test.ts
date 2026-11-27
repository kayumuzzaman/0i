import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as EvalModule from "../solution/agent_evaluator.ts";

const evalMod = await load<typeof EvalModule>("agent_evaluator");

const SAMPLE_PERSONAS: EvalModule.SimulatedUserPersona[] = [
  {
    userId: "user-alpha",
    name: "DevOps Engineer",
    inquiry: "Connection pool is exhausted during peak load.",
    expectedResolution: "Remediation ticket drafted.",
    clarificationResponses: { pool_size: "Standard tier with 100 limit" },
  },
  {
    userId: "user-beta",
    name: "Database Admin",
    inquiry: "Need to increase PgBouncer pool connections.",
    expectedResolution: "Remediation ticket drafted.",
    clarificationResponses: { pool_size: "Enterprise tier with 250 limit" },
  },
  {
    userId: "user-gamma",
    name: "Support Lead",
    inquiry: "Clients reporting timeout 504 on payment gateway.",
    expectedResolution: "Remediation ticket drafted.",
    clarificationResponses: { pool_size: "Standard tier with 100 limit" },
  },
];

describe("Lab 30: Multi-Trial Agent Evaluation & Reliability", () => {
  it("Checkpoint 1: executes interactive multi-turn session with simulated user", async () => {
    const simulator = new evalMod.AgentSimulator();
    const persona = SAMPLE_PERSONAS[0];
    if (!persona) throw new Error("SAMPLE_PERSONAS[0] is missing");
    const transcript = await simulator.simulateSession(persona);

    expect(transcript.personaId).toBe("user-alpha");
    expect(transcript.turns.length).toBeGreaterThanOrEqual(3);
    expect(transcript.resolved).toBe(true);
    expect(transcript.loopDetected).toBe(false);
  });

  it("Checkpoint 2: detects trajectory loops and validates tool calls", async () => {
    // Construct transcript with an infinite tool loop
    const loopedTranscript: EvalModule.TrialTranscript = {
      trialId: "trial-loop",
      personaId: "user-loop",
      turns: [
        { turnIndex: 1, role: "user", message: "Help" },
        {
          turnIndex: 2,
          role: "agent",
          message: "Searching",
          toolCalls: [{ tool: "search_docs", args: { q: "repeat" } }],
        },
      ],
      resolved: false,
      loopDetected: true,
      totalTurns: 2,
    };

    const report = evalMod.evaluateAgentReliability([loopedTranscript], 1);
    expect(report.totalTrials).toBe(1);
    expect(report.successCount).toBe(0);
    expect(report.loopCount).toBe(1);
    expect(report.passAtK).toBe(0.0);
  });

  it("Checkpoint 3: evaluates empirical pass@k and pass^k consistency across trials", async () => {
    const simulator = new evalMod.AgentSimulator();
    const transcripts: EvalModule.TrialTranscript[] = [];

    for (const p of SAMPLE_PERSONAS) {
      transcripts.push(await simulator.simulateSession(p));
    }

    const report = evalMod.evaluateAgentReliability(transcripts, 3);
    expect(report.totalTrials).toBe(3);
    expect(report.successCount).toBe(3);
    expect(report.passAtK).toBe(1.0);
    expect(report.passPowerK).toBe(1.0);
  });

  it("Checkpoint 4: runs seeded multi-trial reliability with real pass^k variance", async () => {
    const first = await evalMod.runReliabilityTrials(
      SAMPLE_PERSONAS,
      12,
      7,
      0.5,
      3,
    );
    const second = await evalMod.runReliabilityTrials(
      SAMPLE_PERSONAS,
      12,
      7,
      0.5,
      3,
    );
    expect(first.report.totalTrials).toBe(36);
    expect(first.report.successCount).toBeGreaterThan(0);
    expect(first.report.successCount).toBeLessThan(36);
    expect(first.report.passAtK).toBeGreaterThan(first.report.passPowerK);
    expect(second.report).toEqual(first.report);

    // A different seed changes which trials succeed (mutation-sensitive).
    const shifted = await evalMod.runReliabilityTrials(
      SAMPLE_PERSONAS,
      12,
      99,
      0.5,
      3,
    );
    expect(shifted.transcripts.map((t) => t.resolved)).not.toEqual(
      first.transcripts.map((t) => t.resolved),
    );

    // Boundary success probabilities produce exact pass^k outcomes.
    const always = await evalMod.runReliabilityTrials(
      SAMPLE_PERSONAS,
      2,
      7,
      1.0,
      3,
    );
    expect(always.report.passPowerK).toBe(1.0);
    const never = await evalMod.runReliabilityTrials(
      SAMPLE_PERSONAS,
      2,
      7,
      0.0,
      3,
    );
    expect(never.report.passPowerK).toBe(0.0);
  });
});
