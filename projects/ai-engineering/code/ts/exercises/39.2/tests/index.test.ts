import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 39.2: Tool Approval Gate with Dry Run Simulation", () => {
  it("previews read actions without requiring approval", () => {
    const mgr = new exMod.ApprovalDryRunManager();
    const preview = mgr.previewAction({
      tool: "query_catalog",
      args: { filter: "prod" },
      impact: "READ_ONLY",
    });

    expect(preview.wouldExecute).toBe(true);
    expect(preview.requiresApproval).toBe(false);

    const gate = mgr.evaluateExecutionGate(
      { tool: "query_catalog", args: {}, impact: "READ_ONLY" },
      false,
    );
    expect(gate.canExecute).toBe(true);
  });

  it("identifies high-impact actions and blocks execution without approval", () => {
    const mgr = new exMod.ApprovalDryRunManager();
    const proposal: ExModule.ActionProposal = {
      tool: "purge_database",
      args: { cascade: true },
      impact: "MUTATING_HIGH",
    };

    const preview = mgr.previewAction(proposal);
    expect(preview.requiresApproval).toBe(true);
    expect(preview.simulatedChanges[0]).toContain(
      "High-risk destructive update",
    );

    // Rejected gate without approval
    const denied = mgr.evaluateExecutionGate(proposal, false);
    expect(denied.canExecute).toBe(false);
    expect(denied.reason).toContain("missing operator approval");

    // Accepted gate with approval
    const approved = mgr.evaluateExecutionGate(proposal, true);
    expect(approved.canExecute).toBe(true);
  });
});
