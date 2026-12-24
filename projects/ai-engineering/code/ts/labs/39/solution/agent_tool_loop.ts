/**
 * Lab 39 Solution: ReAct Agent Tool Loop with Human Approval & Idempotency
 */

import { createHash, randomUUID } from "node:crypto";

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

/** `observation` stays unset while the call runs, or if its outcome was lost. */
export interface IdempotencyRecord {
  payloadHash: string;
  observation?: string;
}

/** A Map in the tests; a durable table in a real service. */
export interface IdempotencyStore {
  get(key: string): IdempotencyRecord | undefined;
  set(key: string, record: IdempotencyRecord): unknown;
}

export class IdempotencyError extends Error {
  constructor(
    readonly status: 400 | 409 | 422,
    message: string,
  ) {
    super(message);
  }
}

function hashPayload(tool: string, args: Record<string, unknown>): string {
  const sortKeys = (_: string, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort())
      : value;
  return createHash("sha256")
    .update(JSON.stringify([tool, args], sortKeys))
    .digest("hex");
}

export class AgentToolLoop {
  private tools = new Map<string, ToolSpec>();
  /** Approved calls, so a retried approval can still be matched to its payload. */
  private approvedCalls = new Map<
    string,
    { tool: string; args: Record<string, unknown> }
  >();
  public status: "IDLE" | "RUNNING" | "WAITING_APPROVAL" | "FINISHED" = "IDLE";
  public pendingApproval: {
    callId: string;
    tool: string;
    args: Record<string, unknown>;
  } | null = null;
  public history: AgentStep[] = [];

  constructor(private readonly store: IdempotencyStore = new Map()) {}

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

    const callId = `call_${randomUUID()}`;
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
    idempotencyKey: string,
  ): AgentStep {
    const pending =
      this.pendingApproval?.callId === callId ? this.pendingApproval : null;
    const call =
      pending ?? (approved ? this.approvedCalls.get(callId) : undefined);
    if (!call) {
      throw new Error(`No pending approval matching callId: ${callId}`);
    }

    if (!approved) {
      this.pendingApproval = null;
      this.status = "FINISHED";
      const step: AgentStep = {
        thought: "Human operator rejected execution.",
        observation: "Execution denied by operator.",
        finalAnswer: "Operation aborted safely.",
      };
      this.history.push(step);
      return step;
    }

    if (!idempotencyKey) {
      throw new IdempotencyError(400, "An idempotency key is required");
    }
    const payloadHash = hashPayload(call.tool, call.args);
    const record = this.store.get(idempotencyKey);
    if (record && record.payloadHash !== payloadHash) {
      throw new IdempotencyError(422, "Key was used with a different payload");
    }
    if (record && record.observation === undefined) {
      throw new IdempotencyError(
        409,
        "Still running, or its result was lost: check before using a new key",
      );
    }

    const tool = this.tools.get(call.tool);
    if (!tool) throw new Error(`Tool not found: ${call.tool}`);
    this.approvedCalls.set(callId, { tool: call.tool, args: call.args });
    if (pending) {
      this.pendingApproval = null;
      this.status = "FINISHED";
    }

    let observation = record?.observation;
    if (observation === undefined) {
      // Claim the key before acting. A crash from here on leaves the claim, so
      // a retry is refused instead of running the action a second time.
      this.store.set(idempotencyKey, { payloadHash });
      observation = tool.execute(call.args);
      this.store.set(idempotencyKey, { payloadHash, observation });
    }

    const step: AgentStep = {
      thought: `Operator approved execution of '${call.tool}'.`,
      observation,
      finalAnswer: `Action completed successfully: ${observation}`,
    };
    if (pending) this.history.push(step);
    return step;
  }
}
