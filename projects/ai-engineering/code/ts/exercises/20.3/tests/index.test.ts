import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 20.3: Multi-Agent Consensus Aggregator", () => {
  it("approves when majority of active agents vote approve", () => {
    const votes: ExModule.AgentVote[] = [
      { agent: "Security", decision: "approve" },
      { agent: "Performance", decision: "approve" },
      { agent: "Compliance", decision: "reject" },
      { agent: "Documentation", decision: "abstain" },
    ];

    const result = exMod.evaluateConsensus(votes, 0.6);
    expect(result.approved).toBe(true);
    expect(result.approvals).toBe(2);
    expect(result.rejections).toBe(1);
    expect(result.abstentions).toBe(1);
    expect(result.ratio).toBeCloseTo(0.67, 2);
  });

  it("rejects when approval ratio is below threshold", () => {
    const votes: ExModule.AgentVote[] = [
      { agent: "Security", decision: "reject" },
      { agent: "Performance", decision: "approve" },
      { agent: "Compliance", decision: "reject" },
    ];

    const result = exMod.evaluateConsensus(votes, 0.5);
    expect(result.approved).toBe(false);
    expect(result.approvals).toBe(1);
    expect(result.rejections).toBe(2);
    expect(result.ratio).toBeCloseTo(0.33, 2);
  });

  it("approves nothing when nobody voted", () => {
    const abstain: ExModule.AgentVote[] = [
      { agent: "Security", decision: "abstain" },
      { agent: "Compliance", decision: "abstain" },
    ];
    for (const votes of [[], abstain]) {
      for (const threshold of [0, 0.5]) {
        expect(exMod.evaluateConsensus(votes, threshold).approved).toBe(false);
      }
    }
  });
});
