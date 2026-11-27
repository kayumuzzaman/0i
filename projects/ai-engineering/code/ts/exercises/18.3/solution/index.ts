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
      // Execute the approved tool
      const obs = await this.tools.execute(pending);
      const content = obs.isError
        ? `Tool Error: ${obs.error}`
        : JSON.stringify(obs.result);
      this.state.messages.push({
        role: "tool",
        content,
        toolResult: obs,
      });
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

  private async stepLoop(): Promise<GatedAgentState> {
    while (this.state.step < this.maxSteps) {
      this.state.step += 1;
      const response = await this.provider.generateNext(this.state.messages);

      const toolCalls =
        response.toolCalls && response.toolCalls.length > 0
          ? response.toolCalls
          : undefined;

      if (toolCalls && toolCalls.length > 0) {
        this.state.messages.push(response);

        // Check if any tool call is protected
        const protectedCall = toolCalls.find((c) =>
          this.protectedTools.has(c.name),
        );

        if (protectedCall) {
          // Pause execution and wait for human decision
          this.state.status = "paused_for_approval";
          this.state.pendingApproval = protectedCall;
          return this.getState();
        }

        // All calls in this turn are safe: execute them
        const observations = await this.tools.executeParallel(toolCalls);
        for (const obs of observations) {
          const content = obs.isError
            ? `Tool Error: ${obs.error}`
            : JSON.stringify(obs.result);
          this.state.messages.push({
            role: "tool",
            content,
            toolResult: obs,
          });
        }
      } else {
        // Final answer reached
        this.state.finalAnswer = response.content;
        this.state.messages.push(response);
        this.state.status = "completed";
        return this.getState();
      }
    }

    if (this.state.status !== "completed") {
      this.state.status = "budget_exceeded";
      this.state.finalAnswer = "Execution stopped: maximum steps exceeded.";
    }

    return this.getState();
  }
}
