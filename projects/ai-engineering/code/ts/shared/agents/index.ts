/**
 * The shared agent & tool layer, TypeScript track.
 *
 * Import from a lab, an exercise, or project:
 *
 * ```ts
 * import { ToolRegistry, type ToolDefinition, type ToolCall, type ToolResult } from "../../shared/agents/index.ts";
 * ```
 */

export {
  type AgentMessage,
  type AgentState,
  type AgentStatus,
  fromResponsesItems,
  type MessageRole,
  MockAgentProvider,
  type ResponsesItem,
  type ResponsesTool,
  type ToolCall,
  type ToolDefinition,
  ToolRegistry,
  type ToolResult,
  toAnthropicTools,
  toOpenAITools,
  toResponsesFunctionCall,
  toResponsesFunctionCallOutput,
  toResponsesItems,
  toResponsesTools,
  validateArguments,
} from "./agents.ts";
