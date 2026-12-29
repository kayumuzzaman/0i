/**
 * Exercise 18.3: Human-in-the-Loop Approval Gate (Reference Solution)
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
  ToolResult,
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

  private state: GatedAgentState;
  /** Protected calls of the current turn that nobody has been asked about yet. */
  private waiting: ToolCall[] = [];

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

    this.state = {
      status: "running",
      messages: [
        {
          role: "system",
          content:
            options.systemPrompt ??
            "You are a helpful assistant with protected tool guards.",
        },
      ],
      step: 0,
    };
  }

  getState(): GatedAgentState {
    return { ...this.state, messages: [...this.state.messages] };
  }

  async run(task: string): Promise<GatedAgentState> {
    this.state.messages.push({ role: "user", content: task });
    return this.stepLoop();
  }

  async resume(decision: ApprovalDecision): Promise<GatedAgentState> {
    if (
      this.state.status !== "paused_for_approval" ||
      !this.state.pendingApproval
    ) {
      throw new Error("Agent is not paused for approval.");
    }

    const pending = this.state.pendingApproval;
    this.state.pendingApproval = undefined;
    this.state.status = "running";

    if (decision.approved) {
      this.addResult(await this.tools.execute(pending));
    } else {
      // Human rejected the call
      const reasonMsg = decision.reason ? `: ${decision.reason}` : "";
      this.state.messages.push({
        role: "tool",
        content: `Action rejected by operator${reasonMsg}. Please choose an alternative plan.`,
        toolResult: {
          callId: pending.id,
          name: pending.name,
          error: `Rejected by operator${reasonMsg}`,
          isError: true,
        },
      });
    }

    return this.stepLoop();
  }

  private addResult(obs: ToolResult): void {
    const content = obs.isError
      ? `Tool Error: ${obs.error}`
      : JSON.stringify(obs.result);
    this.state.messages.push({ role: "tool", content, toolResult: obs });
  }

  private async stepLoop(): Promise<GatedAgentState> {
    while (true) {
      // One turn can hold several protected calls: ask about each of them before the
      // model speaks again, because it needs a result for every call it made.
      const protectedCall = this.waiting.shift();
      if (protectedCall) {
        this.state.status = "paused_for_approval";
        this.state.pendingApproval = protectedCall;
        return this.getState();
      }
      if (this.state.step >= this.maxSteps) break;

      this.state.step += 1;
      const response = await this.provider.generateNext(this.state.messages);
      this.state.messages.push(response);

      const toolCalls = response.toolCalls ?? [];
      if (toolCalls.length === 0) {
        // Final answer reached
        this.state.finalAnswer = response.content;
        this.state.status = "completed";
        return this.getState();
      }

      const isProtected = (call: ToolCall) =>
        this.protectedTools.has(call.name);
      this.waiting = toolCalls.filter(isProtected);
      const safe = toolCalls.filter((call) => !isProtected(call));
      for (const obs of await this.tools.executeParallel(safe)) {
        this.addResult(obs);
      }
    }

    if (this.state.status !== "completed") {
      this.state.status = "budget_exceeded";
      this.state.finalAnswer = "Execution stopped: maximum steps exceeded.";
    }

    return this.getState();
  }
}
