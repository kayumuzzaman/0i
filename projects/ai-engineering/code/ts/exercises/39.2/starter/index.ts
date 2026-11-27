/**
 * Exercise 39.2 Starter: Tool Approval Gate with Dry Run Simulation
 */

export interface ActionProposal {
  tool: string;
  args: Record<string, unknown>;
  impact: "READ_ONLY" | "MUTATING_LOW" | "MUTATING_HIGH";
}

export interface DryRunPreview {
  wouldExecute: boolean;
  simulatedChanges: string[];
  requiresApproval: boolean;
}

export class ApprovalDryRunManager {
  previewAction(_proposal: ActionProposal): DryRunPreview {
    // TODO: Return dry run simulation preview and approval requirement
    return {
      wouldExecute: false,
      simulatedChanges: [],
      requiresApproval: false,
    };
  }

  evaluateExecutionGate(
    _proposal: ActionProposal,
    _userApproved: boolean,
  ): { canExecute: boolean; reason: string } {
    // TODO: Gate high-impact mutations behind operator approval
    return { canExecute: false, reason: "" };
  }
}
