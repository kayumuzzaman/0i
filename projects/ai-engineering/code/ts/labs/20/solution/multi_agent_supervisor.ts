/**
 * Lab 20 Solution: Multi-Agent Supervisor on the real LangGraph runtime.
 *
 * A StateGraph routes work to registered worker nodes. Routing decisions come
 * from a recorded Responses provider injected at a typed seam, never from a
 * hard-coded role string. A MemorySaver checkpointer persists each thread, so
 * a run can be inspected and resumed with a real graph state.
 */

import { randomUUID } from "node:crypto";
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
  type ResponsesTool,
  toResponsesItems,
} from "../../../shared/agents/index.ts";
import { responsesSeamFromEnv } from "../../../shared/live/index.ts";

export type WorkerHandler = (
  prompt: string,
  context: Record<string, string>,
) => string;

export interface WorkflowStep {
  role: string;
  prompt: string;
  outputKey: string;
}

export interface WorkflowResult {
  results: Record<string, string>;
  finalSummary: string;
  threadId: string;
  order: string[];
}

export type RoutingParams = {
  model: string;
  input: ReturnType<typeof toResponsesItems>;
  tools: ResponsesTool[];
};

/** Typed provider seam for the supervisor's routing decision. */
export interface RoutingSeam {
  responses: {
    create(params: RoutingParams): Promise<{ output: ResponsesItem[] }>;
  };
}

/** What a live model is told before it routes (`LIVE=1` only). */
export function liveRoutingSystem(
  roles: readonly string[],
  steps: readonly WorkflowStep[],
): string {
  const listed = steps
    .map((step, index) => `Step ${index}: ${step.prompt}`)
    .join("\n");
  return (
    `You are the supervisor of a team of workers. The workers are: ${roles.join(", ")}. ` +
    `The steps are:\n${listed}\n` +
    "When asked to choose the next worker for a step, call route_to_worker with the role of the worker that should do it."
  );
}

/** A deterministic recorded provider; each call returns one recorded turn. */
export function recordedRoutingProvider(
  turns: readonly (readonly ResponsesItem[])[],
): RoutingSeam & { calls: RoutingParams[] } {
  const calls: RoutingParams[] = [];
  return {
    calls,
    responses: {
      create: async (params) => {
        calls.push(params);
        const turn = calls.length - 1;
        if (turn >= turns.length) throw new Error("Routing script exhausted");
        return { output: [...turns[turn]] };
      },
    },
  };
}

export function routeDecisionFrom(items: readonly ResponsesItem[]): string {
  const messages: AgentMessage[] = fromResponsesItems(items);
  for (const message of messages) {
    const call = message.toolCalls?.[0];
    if (call?.name === "route_to_worker") {
      const args =
        typeof call.arguments === "string"
          ? (JSON.parse(call.arguments) as { role: string })
          : (call.arguments as { role: string });
      if (typeof args.role === "string") return args.role;
    }
  }
  throw new Error("Recorded routing provider did not name a worker");
}

const supervisorState = Annotation.Root({
  results: Annotation<Record<string, string>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  order: Annotation<string[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  stepIndex: Annotation<number>({
    reducer: (_a, b) => b,
    default: () => 0,
  }),
  route: Annotation<string>({
    reducer: (_a, b) => b,
    default: () => "",
  }),
  steps: Annotation<WorkflowStep[]>({
    reducer: (_a, b) => b,
    default: () => [],
  }),
  finalSummary: Annotation<string>({
    reducer: (_a, b) => b,
    default: () => "",
  }),
});

export class MultiAgentSupervisor {
  private readonly workers = new Map<string, WorkerHandler>();
  private readonly sharedBlackboard = new Map<string, string>();
  private readonly checkpointer = new MemorySaver();

  /** Without a provider, `runWorkflow` records one that follows the steps in order. */
  constructor(private readonly routingProvider?: RoutingSeam) {}

  registerWorker(role: string, handler: WorkerHandler): void {
    this.workers.set(role, handler);
  }

  setSharedContext(key: string, value: string): void {
    this.sharedBlackboard.set(key, value);
  }

  getSharedContext(key: string): string | undefined {
    return this.sharedBlackboard.get(key);
  }

  getAllContext(): Record<string, string> {
    return Object.fromEntries(this.sharedBlackboard.entries());
  }

  getCheckpointer(): MemorySaver {
    return this.checkpointer;
  }

  /** Run a single worker inside a real one-node graph with a checkpointer. */
  async routeTask(role: string, prompt: string): Promise<string> {
    const worker = this.workers.get(role);
    if (!worker) throw new Error(`Worker with role "${role}" not registered`);
    const graph = new StateGraph(supervisorState)
      .addNode("worker", () => ({
        order: [role],
        results: { [role]: worker(prompt, this.getAllContext()) },
      }))
      .addEdge(START, "worker")
      .addEdge("worker", END)
      .compile({ checkpointer: this.checkpointer });
    const threadId = `route-${role}-${prompt.length}`;
    // Await the graph: the checkpoint exists, and a failing worker rejects here.
    const final = await graph.invoke(
      { steps: [], results: {}, order: [], stepIndex: 0, route: role },
      { configurable: { thread_id: threadId } },
    );
    return final.results[role];
  }

  /** Run a multi-step workflow as a real StateGraph with conditional routing. */
  async runWorkflow(
    steps: WorkflowStep[],
    options: { threadId?: string; routingProvider?: RoutingSeam } = {},
  ): Promise<WorkflowResult> {
    // The provider of this run, else that of the supervisor, else a recording that
    // follows the steps. Another recording proves that the graph routes on its data.
    const provider =
      options.routingProvider ??
      this.routingProvider ??
      // Offline: a recording that follows the steps. With LIVE=1: a local
      // model routes, told the workers and the steps (shared/live).
      responsesSeamFromEnv(
        recordedRoutingProvider(
          steps.map((step, index) => [
            {
              type: "function_call",
              call_id: `route_${index}`,
              name: "route_to_worker",
              arguments: JSON.stringify({ role: step.role }),
            },
          ]),
        ),
        liveRoutingSystem([...this.workers.keys()], steps),
      );

    const graph = new StateGraph(supervisorState)
      .addNode("supervisor", async (state) => {
        const turn = await provider.responses.create({
          model: "recorded-fixture",
          input: toResponsesItems([
            {
              role: "user",
              content: `Choose the next worker for step ${state.stepIndex}.`,
            },
          ]),
          tools: [
            {
              type: "function" as const,
              name: "route_to_worker",
              description: "Choose the worker role for the next step",
              parameters: {
                type: "object" as const,
                properties: { role: { type: "string" } },
                required: ["role"],
              },
              strict: false,
            },
          ],
        });
        const role = routeDecisionFrom(turn.output);
        if (!this.workers.has(role)) {
          throw new Error(`Supervisor routed to unregistered worker "${role}"`);
        }
        return { route: role };
      })
      .addNode("work", (state) => {
        const step = state.steps[state.stepIndex];
        if (!step) return {};
        const output = this.workers.get(state.route)?.(
          step.prompt,
          this.getAllContext(),
        );
        if (output === undefined) {
          throw new Error(`No output from worker "${state.route}"`);
        }
        this.sharedBlackboard.set(step.outputKey, output);
        return {
          results: { [step.outputKey]: output },
          order: [state.route],
          stepIndex: state.stepIndex + 1,
        };
      })
      .addNode("consolidate", (state) => {
        const parts = Object.entries(state.results).map(
          ([key, value]) => `${key}: ${value}`,
        );
        return {
          finalSummary: `Workflow completed with ${state.steps.length} steps:\n${parts.join("\n")}`,
        };
      })
      .addEdge(START, "supervisor")
      .addEdge("supervisor", "work")
      .addConditionalEdges("work", (state) =>
        state.stepIndex < state.steps.length ? "supervisor" : "consolidate",
      )
      .addEdge("consolidate", END)
      .compile({ checkpointer: this.checkpointer });

    const threadId = options.threadId ?? `workflow-${randomUUID()}`;
    const final = await graph.invoke(
      {
        steps,
        results: {},
        order: [],
        stepIndex: 0,
        route: "",
        finalSummary: "",
      },
      { configurable: { thread_id: threadId } },
    );
    return {
      results: final.results as Record<string, string>,
      finalSummary: final.finalSummary as string,
      threadId,
      order: final.order as string[],
    };
  }
}
