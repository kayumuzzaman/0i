/**
 * Exercise 18.3: Human-in-the-Loop Approval Gate (Starter)
 *
 * Pauses agent execution before invoking dangerous or irreversible tools,
 * preserving state until a human operator approves or rejects the action.
 */

import type {
  AgentMessage,
  AgentStatus,
  MockAgentProvider,
  ToolCall,
  ToolRegistry,
} from "../../../shared/agents/index.ts";

export interface ApprovalDecision {
  approved: boolean;
  reason?: string;
}

export interface GatedAgentState {
  status: AgentStatus;
  messages: AgentMessage[];
  pendingApproval?: ToolCall;
  step: number;
  finalAnswer?: string;
}

export class GatedAgent {
  readonly tools: ToolRegistry;
  readonly provider: MockAgentProvider;
  readonly protectedTools: Set<string>;
  readonly maxSteps: number;

  constructor(options: {
    tools: ToolRegistry;
    provider: MockAgentProvider;
    protectedTools?: string[];
    maxSteps?: number;
    systemPrompt?: string;
  }) {
    this.tools = options.tools;
    this.provider = options.provider;
    this.protectedTools = new Set(options.protectedTools ?? []);
    this.maxSteps = options.maxSteps ?? 5;
  }

  getState(): GatedAgentState {
    throw new Error("TODO: implement GatedAgent.getState");
  }

  async run(_task: string): Promise<GatedAgentState> {
    // TODO: Implement run logic with pause check on protected tools. A turn can hold several
    // calls: run the safe ones, and stop once for each protected one.
    throw new Error("TODO: implement GatedAgent.run");
  }

  async resume(_decision: ApprovalDecision): Promise<GatedAgentState> {
    // TODO: Implement resume logic for approved / rejected tool
    throw new Error("TODO: implement GatedAgent.resume");
  }
}
