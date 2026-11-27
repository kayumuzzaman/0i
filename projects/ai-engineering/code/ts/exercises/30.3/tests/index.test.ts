import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 30.3: Deterministic Simulated User Engine", () => {
  const persona: ExModule.UserPersona = {
    personaId: "dev-sre",
    goal: "Restart stalled deployment pod",
    initialQuery: "My deployment pod pod-xyz is stuck in CrashLoopBackOff.",
    answers: {
      namespace: "The pod is in namespace prod-backend.",
      cluster: "It runs on the primary us-central1 cluster.",
    },
    expectedResult:
      "kubectl rollout restart deployment/pod-xyz -n prod-backend",
  };

  it("simulates a successful multi-turn resolution", async () => {
    let _turnCount = 0;
    const mockAgent: ExModule.AgentFn = (history) => {
      _turnCount++;
      const lastUser = history[history.length - 1].content;
      if (lastUser.includes("CrashLoopBackOff")) {
        return "Which namespace is this pod located in?";
      }
      if (lastUser.includes("prod-backend")) {
        return "Command to run: kubectl rollout restart deployment/pod-xyz -n prod-backend";
      }
      return "Unable to resolve.";
    };

    const sim = await exMod.runUserSimulation(persona, mockAgent, 4);
    expect(sim.converged).toBe(true);
    expect(sim.history[sim.history.length - 1].content).toContain(
      "[SATISFIED]",
    );
    expect(sim.totalTurns).toBe(5); // user, agent, user, agent, user satisfied
  });

  it("handles agent exceeding max rounds without resolution", async () => {
    const unhelpfulAgent: ExModule.AgentFn = () =>
      "Please hold, transferring to human.";

    const sim = await exMod.runUserSimulation(persona, unhelpfulAgent, 2);
    expect(sim.converged).toBe(false);
    expect(sim.history[sim.history.length - 1].content).toContain("[ABORT]");
  });
});
