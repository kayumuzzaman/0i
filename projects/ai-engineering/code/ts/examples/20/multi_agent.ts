/**
 * Chapter 20 Example: Multi-Agent Systems & Frameworks.
 *
 * The supervisor is a real LangGraph StateGraph with a MemorySaver
 * checkpointer. Each specialist's output comes from a recorded Responses
 * fixture injected at a typed provider seam and converted with the shared
 * Responses converters, not from invented wire text inside the node.
 */

import {
  Annotation,
  END,
  MemorySaver,
  START,
  StateGraph,
} from "@langchain/langgraph";
import {
  type AgentMessage,
  fromResponsesItems,
  type ResponsesItem,
} from "../../shared/agents/index.ts";

export interface AgentTask {
  id: string;
  role: "researcher" | "coder" | "reviewer";
  prompt: string;
}

export interface AgentResult {
  taskId: string;
  role: string;
  output: string;
}

/** Typed recorded-provider seam for a specialist's response. */
export interface WorkerResponsesSeam {
  responses: {
    create(params: {
      model: string;
      input: AgentMessage[];
    }): Promise<{ output: ResponsesItem[] }>;
  };
}

export function recordedWorkerProvider(
  script: Readonly<Record<string, readonly ResponsesItem[]>>,
): WorkerResponsesSeam {
  return {
    responses: {
      create: async ({ input }) => {
        const role = input[0]?.content ?? "";
        const items = script[role];
        if (!items) throw new Error(`No recording for worker ${role}`);
        return { output: [...items] };
      },
    },
  };
}

export function textFromResponses(items: readonly ResponsesItem[]): string {
  const messages = fromResponsesItems(items);
  return messages
    .map((m) => m.content)
    .filter(Boolean)
    .join("\n");
}

const workerScript: Readonly<Record<string, readonly ResponsesItem[]>> = {
  research: [
    {
      type: "message",
      role: "assistant",
      content:
        "Time complexity O(1) get/put via hash map and doubly linked list.",
    },
  ],
  code: [
    {
      type: "message",
      role: "assistant",
      content: "LRUCache class with capacity, get, and put implemented.",
    },
  ],
  review: [
    {
      type: "message",
      role: "assistant",
      content:
        "Edge cases verified (eviction on full capacity, key update reordering).",
    },
  ],
};

const supervisorState = Annotation.Root({
  step: Annotation<number>({ reducer: (_a, b) => b, default: () => 0 }),
});

export class MultiAgentSupervisor {
  private readonly sharedContext = new Map<string, string>();
  private readonly provider: WorkerResponsesSeam;
  private readonly checkpointer = new MemorySaver();

  constructor(
    provider: WorkerResponsesSeam = recordedWorkerProvider(workerScript),
  ) {
    this.provider = provider;
  }

  getCheckpointer(): MemorySaver {
    return this.checkpointer;
  }

  async executeTask(taskDesc: string): Promise<string[]> {
    const logs: string[] = [];
    const log = (message: string) => {
      logs.push(message);
      console.log(message);
    };

    const runWorker = async (
      role: string,
      prompt: string,
      key: string,
      stepNumber: number,
    ) => {
      log(`[Supervisor] Delegated step ${stepNumber} to ${role}: "${prompt}"`);
      const recorded = await this.provider.responses.create({
        model: "recorded-fixture",
        input: [{ role: "user", content: key }],
      });
      const output = textFromResponses(recorded.output);
      this.sharedContext.set(key, output);
      log(`[${role}] Completed: ${output}`);
      return { step: this.sharedContext.size };
    };

    const graph = new StateGraph(supervisorState)
      .addNode("start", () => {
        log(`[Supervisor] Inbound task: "${taskDesc}"`);
        return { step: 0 };
      })
      .addNode("research", () =>
        runWorker(
          "ResearchAgent",
          "Find LRU cache complexity and interfaces",
          "research",
          1,
        ),
      )
      .addNode("code", () =>
        runWorker(
          "CodingAgent",
          "Write LRU cache TypeScript/Python implementation",
          "code",
          2,
        ),
      )
      .addNode("review", () =>
        runWorker(
          "ReviewAgent",
          "Review implementation for edge cases",
          "review",
          3,
        ),
      )
      .addNode("consolidate", () => {
        log("[Supervisor] Consolidated Final Result:");
        log("- Design: Doubly linked list + Map (O(1) lookups and updates).");
        log("- Implementation: Complete with capacity-bounded eviction.");
        log("- Verification: Approved by ReviewAgent.");
        return { step: 4 };
      })
      .addEdge(START, "start")
      .addEdge("start", "research")
      .addEdge("research", "code")
      .addEdge("code", "review")
      .addEdge("review", "consolidate")
      .addEdge("consolidate", END)
      .compile({ checkpointer: this.checkpointer });

    await graph.invoke(
      { step: 0 },
      { configurable: { thread_id: `example-20-${taskDesc.length}` } },
    );
    return logs;
  }

  getContext(key: string): string | undefined {
    return this.sharedContext.get(key);
  }
}

export async function main(): Promise<void> {
  const supervisor = new MultiAgentSupervisor();
  await supervisor.executeTask("Implement and document an LRU cache algorithm");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
