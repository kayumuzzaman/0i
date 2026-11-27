import type {
  ToolCall,
  ToolRegistry,
  ToolResult,
} from "../../../shared/agents/index.ts";

export interface ExecutionBudget {
  maxCalls?: number;
  maxErrors?: number;
}

export interface BudgetExecutionSummary {
  results: ToolResult[];
  completedCount: number;
  abortedEarly: boolean;
  abortReason?: string;
}

export async function executeWithBudget(
  _registry: ToolRegistry,
  _calls: readonly ToolCall[],
  _budget: ExecutionBudget,
): Promise<BudgetExecutionSummary> {
  throw new Error(
    "TODO: executeWithBudget - execute tool calls with budget guard",
  );
}
