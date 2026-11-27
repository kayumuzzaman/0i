/**
 * Chapter 19 Example: a REAL LangGraph graph, checkpoints and time travel.
 *
 * The graph is built with the installed `@langchain/langgraph` runtime through
 * `shared/graph`. It uses real typed state channels and reducers, a conditional
 * edge, a real in-memory checkpointer, and a real checkpoint fork. No model is
 * called: the agent node reads recorded turns from a typed provider seam and
 * the tool node reads a recorded tool result. Those fixtures are injected, not
 * produced by keyword matching on the question.
 *
 * Run it with `pnpm exec tsx examples/19/graph.ts`. The output is recorded in
 * `graph.txt`, matching the Python twin byte for byte.
 */

import {
  type AgentGraphState,
  agentState,
  createGraph,
  END,
  forkFrom,
  graphHistory,
  MemoryCheckpointer,
  threadConfig,
} from "../../shared/graph/index.ts";

export interface RecordedTurn {
  content: string;
  toolCalls?: { name: string; args: Record<string, unknown> }[];
}

/** A typed provider seam: turns are recorded fixtures, never model calls. */
export class RecordedTurnProvider {
  private index = 0;

  constructor(private readonly turns: readonly RecordedTurn[]) {}

  nextTurn(): RecordedTurn {
    const turn = this.turns[this.index];
    if (!turn) throw new Error("Recorded provider ran out of turns");
    this.index += 1;
    return turn;
  }
}

const AGENT_TURNS: readonly RecordedTurn[] = [
  {
    content: "I need to check cluster metrics.",
    toolCalls: [{ name: "query_metrics", args: { metric: "cache_hit_ratio" } }],
  },
  // The template is recorded; the observed tool value is inserted by the node.
  { content: "Kestrel cache hit ratio is {value} across 8 gateway nodes." },
];

/** Recorded tool results, keyed by tool name. */
const RECORDED_TOOL_RESULTS: Record<string, string> = {
  query_metrics: JSON.stringify({ metric: "cache_hit_ratio", value: "94.2%" }),
};

function lastToolValue(state: AgentGraphState): string {
  const tool = [...state.messages].reverse().find((m) => m.role === "tool");
  if (!tool) return "unknown";
  try {
    const parsed = JSON.parse(tool.content) as { value?: string };
    return parsed.value ?? tool.content;
  } catch {
    return tool.content;
  }
}

export function createCacheGraph(
  checkpointer: MemoryCheckpointer,
  turns: readonly RecordedTurn[],
) {
  const provider = new RecordedTurnProvider(turns);
  return createGraph({
    schema: agentState,
    nodes: {
      agent: (state: AgentGraphState) => {
        const turn = provider.nextTurn();
        const content = turn.content.replace("{value}", lastToolValue(state));
        return {
          messages: [
            {
              role: "assistant",
              content,
              ...(turn.toolCalls
                ? {
                    toolCalls: turn.toolCalls.map((call) => ({
                      ...call,
                      id: `call-${state.step + 1}`,
                      arguments: call.args,
                    })),
                  }
                : {}),
            },
          ],
          lastNode: "agent",
          step: state.step + 1,
        };
      },
      tools: (state: AgentGraphState) => {
        const last = state.messages[state.messages.length - 1];
        const name = last?.toolCalls?.[0]?.name ?? "";
        return {
          messages: [
            {
              role: "tool",
              content:
                RECORDED_TOOL_RESULTS[name] ??
                JSON.stringify({ value: "unknown" }),
            },
          ],
          lastNode: "tools",
          step: state.step + 1,
        };
      },
    },
    edges: [["tools", "agent"]],
    conditionalEdges: {
      // Real router: the recorded turn's tool calls decide the next node.
      agent: (state: AgentGraphState) =>
        state.messages[state.messages.length - 1]?.toolCalls?.length
          ? "tools"
          : END,
    },
    checkpointer,
  });
}

export async function main(): Promise<void> {
  const checkpointer = new MemoryCheckpointer();
  const app = createCacheGraph(checkpointer, AGENT_TURNS);

  console.log("=== Initial Run (Thread: session-1) ===");
  const finalState = (await app.invoke(
    {
      messages: [
        { role: "user", content: "What is our current cache performance?" },
      ],
    },
    threadConfig("session-1"),
  )) as AgentGraphState;
  console.log(
    `Final answer: ${finalState.messages[finalState.messages.length - 1]?.content}`,
  );
  console.log(`Total steps: ${finalState.step}`);

  console.log("\n=== Checkpoint History ===");
  const history = (await graphHistory(app, "session-1")).filter(
    (snap) => (snap.values as Partial<AgentGraphState>).lastNode,
  );
  for (const snap of history) {
    const values = snap.values as AgentGraphState;
    const next = snap.next.length > 0 ? snap.next.join(",") : "END";
    console.log(
      `[cp-${values.step}] Node: ${values.lastNode.padEnd(6)} | Messages: ${values.messages.length} | Next: ${next}`,
    );
  }

  console.log("\n=== Time Travel & Branching (Fork from Checkpoint 2) ===");
  await forkFrom(app, "session-1", "tools", {
    messages: [
      {
        role: "tool",
        content: JSON.stringify({
          metric: "cache_hit_ratio",
          value: "99.8% (warm-cache)",
        }),
      },
    ],
    lastNode: "tools",
  });
  // A fresh recorded provider: the branch only needs the final-answer turn.
  const finalTurn = AGENT_TURNS[1];
  if (!finalTurn)
    throw new Error("AGENT_TURNS is missing the final-answer turn");
  const branchedApp = createCacheGraph(checkpointer, [finalTurn]);
  const branchedState = (await branchedApp.invoke(
    null,
    threadConfig("session-1"),
  )) as AgentGraphState;
  console.log(
    `Branched answer: ${branchedState.messages[branchedState.messages.length - 1]?.content}`,
  );
  console.log(`Branched thread steps: ${branchedState.step}`);
}

if (process.argv[1]?.endsWith("graph.ts")) {
  await main();
}
