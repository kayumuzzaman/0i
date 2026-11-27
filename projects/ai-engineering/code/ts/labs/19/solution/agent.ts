/**
 * Lab 19: a REAL LangGraph agent with checkpoints and an approval interrupt.
 *
 * The graph is compiled by the installed LangGraph runtime through
 * `shared/graph`. Its approval gate calls the real `interrupt()` inside a node
 * and resumes with `Command(resume=...)`; both are executed and persisted by
 * LangGraph, not by a boolean on a hand-rolled state object. The model turn is
 * a recorded fixture injected through `shared/agents.MockAgentProvider`.
 *
 * The checkpointer here is LangGraph's real in-memory saver. A durable backend
 * (for example a Postgres saver) implements the same BaseCheckpointSaver
 * interface; no database or Docker is required for this lab.
 */

import {
  type AgentMessage,
  type AgentStatus,
  type MockAgentProvider,
  type ToolCall,
  type ToolDefinition,
  ToolRegistry,
  type ToolResult,
} from "../../../shared/agents/index.ts";
import {
  Annotation,
  appendMessages,
  Command,
  type CompiledAgentGraph,
  createGraph,
  END,
  interrupt,
  lastValue,
  MemoryCheckpointer,
  resumeGraph,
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

/** The memory checkpointer is LangGraph's real BaseCheckpointSaver. */
export class MemorySaver extends MemoryCheckpointer {}

/** Tool definitions used in the lab. */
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

/** Recorded assistant turns for the offline provider seam. */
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

/** Conditional router: a recorded tool call continues the loop. */
export function shouldContinue(state: LabGraphState): string {
  const last = state.messages[state.messages.length - 1];
  return last?.toolCalls?.length ? "tools" : END;
}

/** Build and compile the real graph. */
export function buildLabAgent(
  provider: MockAgentProvider,
  checkpointer: MemorySaver,
  options?: { registry?: ToolRegistry; sensitiveTools?: Set<string> },
): CompiledAgentGraph {
  const defaults = createLabTools();
  const registry = options?.registry ?? defaults.registry;
  const sensitiveTools = options?.sensitiveTools ?? defaults.sensitiveTools;

  return createGraph({
    schema: labState,
    nodes: {
      agent: async (state: LabGraphState) => {
        const response = await provider.generateNext(state.messages);
        return {
          messages: [response],
          lastNode: "agent",
          step: state.step + 1,
          status: response.toolCalls?.length ? "running" : "completed",
        };
      },
      tools: async (state: LabGraphState) => {
        const last = state.messages[state.messages.length - 1];
        const call = last?.toolCalls?.[0];
        if (!call) return { lastNode: "tools", step: state.step + 1 };

        if (sensitiveTools.has(call.name)) {
          // A real LangGraph interrupt: the runtime persists this node and
          // re-runs it from the start when a Command(resume=...) arrives.
          const decision = interrupt({ type: "approval", call });
          const approved =
            typeof decision === "boolean"
              ? decision
              : decision?.approved === true;

          if (approved) {
            const result = await registry.execute(call);
            return {
              status: "running",
              pendingApproval: null,
              approved: null,
              lastNode: "tools",
              step: state.step + 1,
              messages: [
                {
                  role: "tool",
                  content: JSON.stringify(result.result),
                  toolResult: result,
                },
              ],
            };
          }

          const rejected: ToolResult = {
            callId: call.id,
            name: call.name,
            error: "Action rejected by human supervisor.",
            isError: true,
          };
          return {
            status: "running",
            pendingApproval: null,
            approved: null,
            lastNode: "tools",
            step: state.step + 1,
            messages: [
              {
                role: "tool",
                content: JSON.stringify({ error: rejected.error }),
                toolResult: rejected,
              },
            ],
          };
        }

        const result = await registry.execute(call);
        const content =
          typeof result.result === "string"
            ? result.result
            : JSON.stringify(result.result);
        return {
          messages: [{ role: "tool", content, toolResult: result }],
          lastNode: "tools",
          step: state.step + 1,
        };
      },
    },
    edges: [["tools", "agent"]],
    conditionalEdges: { agent: shouldContinue },
    checkpointer,
  });
}

/** Resume an interrupted run by delivering the supervisor's decision. */
export async function resumeWithApproval(
  graph: CompiledAgentGraph,
  threadId: string,
  approved: boolean,
): Promise<LabGraphState> {
  return (await resumeGraph(graph, threadId, { approved })) as LabGraphState;
}

/** Re-exported so readers can build a config without learning the raw shape. */
export { Command, threadConfig };
