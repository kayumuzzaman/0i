/**
 * Lab 19 Starter: build the real graph, approval interrupt and resume.
 *
 * TODO:
 * 1. `shouldContinue` — route to "tools" when the last recorded assistant turn
 *    carries tool calls, otherwise to END.
 * 2. `buildLabAgent` — compile a real LangGraph graph with an `agent` node that
 *    calls the provider, a `tools` node that calls `interrupt()` for sensitive
 *    tools, and a conditional edge back to `agent`.
 * 3. `resumeWithApproval` — deliver the supervisor decision with a real
 *    `Command(resume=...)`.
 *
 * The recorded fixtures and tool registry are already wired for you.
 */

import {
  type AgentMessage,
  type AgentStatus,
  type MockAgentProvider,
  type ToolCall,
  type ToolDefinition,
  ToolRegistry,
} from "../../../shared/agents/index.ts";
import {
  Annotation,
  appendMessages,
  Command,
  type CompiledAgentGraph,
  lastValue,
  MemoryCheckpointer,
  threadConfig,
} from "../../../shared/graph/index.ts";

export const labState = Annotation.Root({
  messages: Annotation<AgentMessage[]>({
    reducer: (left, right) => appendMessages(left, right),
    default: () => [],
  }),
  step: Annotation<number>({
    reducer: (left, right) => lastValue(left, right) ?? 0,
    default: () => 0,
  }),
  lastNode: Annotation<string>({
    reducer: (left, right) => lastValue(left, right) ?? "",
    default: () => "",
  }),
  status: Annotation<AgentStatus>({
    reducer: (left, right) => lastValue(left, right) ?? "running",
    default: () => "running",
  }),
  maxSteps: Annotation<number>({
    reducer: (left, right) => lastValue(left, right) ?? 10,
    default: () => 10,
  }),
  pendingApproval: Annotation<ToolCall | null>({
    reducer: (left, right) => lastValue(left, right) ?? null,
    default: () => null,
  }),
  approved: Annotation<boolean | null>({
    reducer: (left, right) => lastValue(left, right) ?? null,
    default: () => null,
  }),
});

export type LabGraphState = typeof labState.State;

export class MemorySaver extends MemoryCheckpointer {}

export function createLabTools(): {
  registry: ToolRegistry;
  sensitiveTools: Set<string>;
} {
  const registry = new ToolRegistry();
  const sensitiveTools = new Set<string>(["draft_ticket"]);
  const searchTool: ToolDefinition = {
    name: "search_docs",
    description: "Search Kestrel engineering knowledge base.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
    execute: (args: Record<string, unknown>) =>
      String(args.query).includes("cache")
        ? "Kestrel gateway utilizes two-tier caching: in-memory L1 and Redis L2."
        : "General documentation match: Kestrel microservice platform.",
  };
  const ticketTool: ToolDefinition = {
    name: "draft_ticket",
    description: "Create a draft support ticket (requires approval).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
      },
      required: ["title", "description"],
    },
    execute: (args: Record<string, unknown>) => ({
      ticketId: "KES-TICKET-8821",
      title: String(args.title),
      status: "draft_created",
      priority: String(args.priority ?? "medium"),
    }),
  };
  registry.register(searchTool);
  registry.register(ticketTool);
  return { registry, sensitiveTools };
}

export const SCRIPTED_RESPONSES: Record<string, AgentMessage[]> = {
  readOnly: [
    {
      role: "assistant",
      content:
        "Let me check the Kestrel documentation for cache configuration.",
      toolCalls: [
        {
          id: "call-1",
          name: "search_docs",
          arguments: { query: "cache configuration" },
        },
      ],
    },
    {
      role: "assistant",
      content:
        "According to the docs, Kestrel uses a two-tier caching system with in-memory L1 and Redis L2.",
    },
  ],
  sensitiveApproval: [
    {
      role: "assistant",
      content: "I will draft a high-priority incident ticket for this outage.",
      toolCalls: [
        {
          id: "call-ticket-1",
          name: "draft_ticket",
          arguments: {
            title: "Outage in Gateway Service",
            description:
              "Gateway response error rate exceeded 5% over 10 minutes.",
            priority: "high",
          },
        },
      ],
    },
    {
      role: "assistant",
      content:
        "Ticket KES-TICKET-8821 has been drafted for supervisor sign-off.",
    },
  ],
};

export function shouldContinue(state: LabGraphState): string {
  void state;
  throw new Error("TODO: implement shouldContinue in the starter");
}

export function buildLabAgent(
  provider: MockAgentProvider,
  checkpointer: MemorySaver,
  options?: { registry?: ToolRegistry; sensitiveTools?: Set<string> },
): CompiledAgentGraph {
  void provider;
  void checkpointer;
  void options;
  // Hints: createGraph({ schema: labState, nodes: { agent, tools },
  //   edges: [["tools", "agent"]], conditionalEdges: { agent: shouldContinue },
  //   checkpointer }); call interrupt({ type: "approval", call }) in `tools`.
  throw new Error("TODO: implement buildLabAgent in the starter");
}

export async function resumeWithApproval(
  graph: CompiledAgentGraph,
  threadId: string,
  approved: boolean,
): Promise<LabGraphState> {
  void graph;
  void threadId;
  void approved;
  throw new Error("TODO: implement resumeWithApproval in the starter");
}

export { Command, threadConfig };
