/**
 * Exercise 16.1: Parallel tool execution handling (TypeScript solution).
 *
 * Models often emit multiple tool calls within a single response turn.
 * The execution harness must run them concurrently, isolate failures so
 * one broken tool call does not abort siblings, preserve the exact input order,
 * and format tool result messages for the conversation history.
 */

import type {
  AgentMessage,
  ToolCall,
  ToolRegistry,
  ToolResult,
} from "../../../shared/agents/index.ts";

/**
 * Executes an array of tool calls in parallel with error isolation.
 * Guarantees that results are returned in the exact order of the input calls.
 * If a tool call throws an exception or rejects, its error is trapped into
 * a ToolResult with isError: true, allowing sibling tool calls to complete.
 */
export async function executeParallelWithIsolation(
  registry: ToolRegistry,
  calls: readonly ToolCall[],
): Promise<ToolResult[]> {
  const promises = calls.map(async (call): Promise<ToolResult> => {
    try {
      return await registry.execute(call);
    } catch (err) {
      return {
        callId: call.id,
        name: call.name,
        error: `Unexpected execution failure in tool "${call.name}": ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      };
    }
  });

  return Promise.all(promises);
}

/**
 * Formats tool execution results into conversation messages (role: "tool").
 */
export function formatToolResultsAsMessages(
  results: readonly ToolResult[],
): AgentMessage[] {
  return results.map((res) => ({
    role: "tool",
    content: JSON.stringify(res.isError ? { error: res.error } : res.result),
    toolResult: res,
  }));
}

/**
 * Runs a parallel tool batch: executes calls concurrently and formats messages.
 */
export async function runParallelTurn(
  registry: ToolRegistry,
  calls: readonly ToolCall[],
): Promise<{ results: ToolResult[]; messages: AgentMessage[] }> {
  const results = await executeParallelWithIsolation(registry, calls);
  const messages = formatToolResultsAsMessages(results);
  return { results, messages };
}
