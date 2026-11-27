/**
 * Lab 39 Starter: ReAct Agent Tool Loop with Human Approval & Idempotency
 * Complete the TODO sections to pass all checkpoints.
 */

export interface ToolSpec {
  name: string;
  description: string;
  isDangerous: boolean;
  execute: (args: Record<string, unknown>) => string;
}

export interface AgentStep {
  thought: string;
  action?: { tool: string; args: Record<string, unknown>; callId: string };
  observation?: string;
  finalAnswer?: string;
}

export class AgentToolLoop {
  public status: "IDLE" | "RUNNING" | "WAITING_APPROVAL" | "FINISHED" = "IDLE";
  public pendingApproval: {
    callId: string;
    tool: string;
    args: Record<string, unknown>;
  } | null = null;
  public history: AgentStep[] = [];

  registerTool(_tool: ToolSpec): void {
    // TODO: Register tool
  }

  runTurn(
    _prompt: string,
    _plannedTool?: { name: string; args: Record<string, unknown> },
  ): {
    status: "WAITING_APPROVAL" | "FINISHED";
    step: AgentStep;
  } {
    // TODO: Execute read tools automatically or pause for human approval if isDangerous
    return { status: "FINISHED", step: { thought: "" } };
  }

  resolveApproval(
    _callId: string,
    _approved: boolean,
    _idempotencyKey?: string,
  ): AgentStep {
    // TODO: Resolve pending approval and execute idempotently
    return { thought: "" };
  }
}
