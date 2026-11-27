/**
 * Exercise 39.2 Solution: Tool Approval Gate with Dry Run Simulation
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
  previewAction(proposal: ActionProposal): DryRunPreview {
    const isDangerous = proposal.impact === "MUTATING_HIGH";
    const changes: string[] = [];

    if (proposal.impact === "READ_ONLY") {
      changes.push(`Read inspection for ${proposal.tool}`);
    } else if (proposal.impact === "MUTATING_LOW") {
      changes.push(`Low-risk modification to ${JSON.stringify(proposal.args)}`);
    } else {
      changes.push(
        `High-risk destructive update on ${proposal.tool}: ${JSON.stringify(proposal.args)}`,
      );
    }

    return {
      wouldExecute: true,
      simulatedChanges: changes,
      requiresApproval: isDangerous,
    };
  }

  evaluateExecutionGate(
    proposal: ActionProposal,
    userApproved: boolean,
  ): { canExecute: boolean; reason: string } {
    if (proposal.impact !== "MUTATING_HIGH") {
      return {
        canExecute: true,
        reason: "Autonomous execution permitted for non-critical impact.",
      };
    }

    if (!userApproved) {
      return {
        canExecute: false,
        reason: "High-impact tool execution denied: missing operator approval.",
      };
    }

    return {
      canExecute: true,
      reason: "Operator verified and approved high-impact action.",
    };
  }
}
