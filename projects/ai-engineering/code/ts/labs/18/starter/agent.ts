/**
 * Lab 18: ReAct Agent from Scratch (TypeScript starter).
 *
 * YOUR TASK: implement a ReAct loop that executes planned tool calls from a
 * recorded Responses provider, captures reflections from recorded reasoning,
 * and enforces real token/cost budgets and periodic-cycle detection. Check the
 * budget before the tools of a reply run, and count from zero in every run.
 */

import type { ResponsesSeam } from "../../../examples/18/recorded.ts";
import type {
  AgentMessage,
  AgentStatus,
  MockAgentProvider,
  ToolCall,
  ToolDefinition,
  ToolRegistry,
  ToolResult,
} from "../../../shared/agents/index.ts";

export interface Reflection {
  step: number;
  note: string;
}

export interface StepResult {
  step: number;
  thought?: string;
  plan?: string;
  reflection?: string;
  toolCalls?: ToolCall[];
  observations?: ToolResult[];
  finalAnswer?: string;
}

export type RunStatus = AgentStatus | "cycle_detected";

export interface BudgetUsage {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalCost: number;
  isExceeded: boolean;
  exceededReason: string | null;
}

export interface RunResult {
  finalAnswer: string;
  steps: StepResult[];
  status: RunStatus;
  totalSteps: number;
  messages: AgentMessage[];
  plan: string;
  reflections: Reflection[];
  budget: BudgetUsage;
  cycle?: { repeatedSignature: string; cycleLength: number };
}

export interface AgentOptions {
  tools: ToolRegistry;
  provider: MockAgentProvider | ResponsesSeam;
  recordedTools?: readonly ToolDefinition[];
  systemPrompt?: string;
  maxSteps?: number;
  maxTokens?: number;
  maxCost?: number;
  detectCycles?: boolean;
}

export class CycleDetector {
  record(
    _call: ToolCall,
  ):
    | { hasCycle: boolean; cycleLength: number; repeatedSignature: string }
    | undefined {
    throw new Error("TODO: CycleDetector.record - detect periodic tool cycles");
  }
}

export class ReActAgent {
  async run(_task: string): Promise<RunResult> {
    throw new Error(
      "TODO: ReActAgent.run - execute recorded plan with budgets",
    );
  }
}
