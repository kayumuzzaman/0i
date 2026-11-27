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
  registry: ToolRegistry,
  calls: readonly ToolCall[],
  budget: ExecutionBudget,
): Promise<BudgetExecutionSummary> {
  const maxCalls = budget.maxCalls ?? Number.POSITIVE_INFINITY;
  const maxErrors = budget.maxErrors ?? Number.POSITIVE_INFINITY;

  const results: ToolResult[] = [];
  let errorCount = 0;
  let aborted = false;
  let abortReason: string | undefined;

  for (let i = 0; i < calls.length; i += 1) {
    if (results.length >= maxCalls) {
      aborted = true;
      abortReason = `Tool call budget exceeded: maximum ${maxCalls} calls allowed.`;
      break;
    }

    const res = await registry.execute(calls[i]);
    results.push(res);

    if (res.isError) {
      errorCount += 1;
      if (errorCount >= maxErrors) {
        aborted = true;
        abortReason = `Error threshold exceeded: maximum ${maxErrors} errors reached.`;
        break;
      }
    }
  }

  return {
    results,
    completedCount: results.length,
    abortedEarly: aborted,
    abortReason,
  };
}
