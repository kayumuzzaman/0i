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

export class AgentToolLoop {
  public status: "IDLE" | "RUNNING" | "WAITING_APPROVAL" | "FINISHED" = "IDLE";
  public pendingApproval: {
    callId: string;
    tool: string;
    args: Record<string, unknown>;
  } | null = null;
  public history: AgentStep[] = [];

  constructor(readonly store: IdempotencyStore = new Map()) {}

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
    _idempotencyKey: string,
  ): AgentStep {
    // TODO: Resolve the approval and run the tool at most once per key. Throw
    // IdempotencyError: 400 without a key, 422 if the key was used with another
    // tool or arguments (compare a SHA-256 hash), 409 while the first request is
    // unfinished. Store the claim before you run the tool.
    return { thought: "" };
  }
}
