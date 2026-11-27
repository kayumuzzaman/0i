/**
 * Exercise 16.1: Parallel tool execution handling (TypeScript starter).
 *
 * YOUR TASK: Implement parallel tool execution with error isolation
 * and result formatting for conversation context.
 */

import type {
  AgentMessage,
  ToolCall,
  ToolRegistry,
  ToolResult,
} from "../../../shared/agents/index.ts";

export async function executeParallelWithIsolation(
  _registry: ToolRegistry,
  _calls: readonly ToolCall[],
): Promise<ToolResult[]> {
  throw new Error(
    "TODO: executeParallelWithIsolation - run calls concurrently and isolate errors",
  );
}

export function formatToolResultsAsMessages(
  _results: readonly ToolResult[],
): AgentMessage[] {
  throw new Error(
    "TODO: formatToolResultsAsMessages - format ToolResult[] into AgentMessage[]",
  );
}

export async function runParallelTurn(
  _registry: ToolRegistry,
  _calls: readonly ToolCall[],
): Promise<{ results: ToolResult[]; messages: AgentMessage[] }> {
  throw new Error(
    "TODO: runParallelTurn - coordinate parallel execution and message formatting",
  );
}
