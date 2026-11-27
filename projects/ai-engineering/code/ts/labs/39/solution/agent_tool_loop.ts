/**
 * Lab 39 Solution: ReAct Agent Tool Loop with Human Approval & Idempotency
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
  private tools = new Map<string, ToolSpec>();
  private idempotencyStore = new Map<string, string>();
  public status: "IDLE" | "RUNNING" | "WAITING_APPROVAL" | "FINISHED" = "IDLE";
  public pendingApproval: {
    callId: string;
    tool: string;
    args: Record<string, unknown>;
  } | null = null;
  public history: AgentStep[] = [];

  registerTool(tool: ToolSpec): void {
    this.tools.set(tool.name, tool);
  }

  runTurn(
    prompt: string,
    plannedTool?: { name: string; args: Record<string, unknown> },
  ): {
    status: "WAITING_APPROVAL" | "FINISHED";
    step: AgentStep;
  } {
    this.status = "RUNNING";

    if (!plannedTool) {
      const step: AgentStep = {
        thought: `Direct synthesis for: ${prompt}`,
        finalAnswer: `Resolved: ${prompt}`,
      };
      this.history.push(step);
      this.status = "FINISHED";
      return { status: "FINISHED", step };
    }

    const tool = this.tools.get(plannedTool.name);
    if (!tool) {
      throw new Error(`Tool not registered: ${plannedTool.name}`);
    }

    const callId = `call_${Date.now()}`;
    if (tool.isDangerous) {
      this.status = "WAITING_APPROVAL";
      this.pendingApproval = {
        callId,
        tool: tool.name,
        args: plannedTool.args,
      };
      const step: AgentStep = {
        thought: `I need to execute dangerous tool '${tool.name}', requesting operator sign-off.`,
        action: { tool: tool.name, args: plannedTool.args, callId },
      };
      this.history.push(step);
      return { status: "WAITING_APPROVAL", step };
    }

    const observation = tool.execute(plannedTool.args);
    const step: AgentStep = {
      thought: `Executing read tool '${tool.name}'.`,
      action: { tool: tool.name, args: plannedTool.args, callId },
      observation,
      finalAnswer: `Observation received: ${observation}`,
    };
    this.history.push(step);
    this.status = "FINISHED";
    return { status: "FINISHED", step };
  }

  resolveApproval(
    callId: string,
    approved: boolean,
    idempotencyKey?: string,
  ): AgentStep {
    if (
      this.status !== "WAITING_APPROVAL" ||
      !this.pendingApproval ||
      this.pendingApproval.callId !== callId
    ) {
      throw new Error(`No pending approval matching callId: ${callId}`);
    }

    const { tool: toolName, args } = this.pendingApproval;
    const tool = this.tools.get(toolName);
    if (!tool) throw new Error(`Tool not found: ${toolName}`);
    this.pendingApproval = null;
    this.status = "FINISHED";

    if (!approved) {
      const step: AgentStep = {
        thought: "Human operator rejected execution.",
        observation: "Execution denied by operator.",
        finalAnswer: "Operation aborted safely.",
      };
      this.history.push(step);
      return step;
    }

    const cached = idempotencyKey
      ? this.idempotencyStore.get(idempotencyKey)
      : undefined;
    let observation: string;
    if (cached !== undefined) {
      observation = cached;
    } else {
      observation = tool.execute(args);
      if (idempotencyKey) {
        this.idempotencyStore.set(idempotencyKey, observation);
      }
    }

    const step: AgentStep = {
      thought: `Operator approved execution of '${toolName}'.`,
      observation,
      finalAnswer: `Action completed successfully: ${observation}`,
    };
    this.history.push(step);
    return step;
  }
}
