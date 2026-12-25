/**
 * Lab 20 Starter: Multi-Agent Supervisor.
 *
 * YOUR TASK: build a real LangGraph StateGraph whose supervisor node takes
 * routing decisions from a recorded Responses provider seam, routes work to
 * worker nodes, and persists each thread in a checkpointer.
 */

import type { MemorySaver } from "@langchain/langgraph";
import type {
  ResponsesItem,
  ResponsesTool,
} from "../../../shared/agents/index.ts";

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
  input: unknown;
  tools: ResponsesTool[];
};

export interface RoutingSeam {
  responses: {
    create(params: RoutingParams): Promise<{ output: ResponsesItem[] }>;
  };
}

export function recordedRoutingProvider(
  _turns: readonly (readonly ResponsesItem[])[],
): RoutingSeam & { calls: RoutingParams[] } {
  throw new Error("TODO: recordedRoutingProvider - deterministic routing seam");
}

export function routeDecisionFrom(_items: readonly ResponsesItem[]): string {
  throw new Error(
    "TODO: routeDecisionFrom - read the recorded routing decision",
  );
}

export class MultiAgentSupervisor {
  // TODO: runWorkflow uses this provider when its options do not name one.
  constructor(readonly routingProvider?: RoutingSeam) {}

  registerWorker(_role: string, _handler: WorkerHandler): void {
    throw new Error("TODO: registerWorker");
  }
  setSharedContext(_key: string, _value: string): void {
    throw new Error("TODO: setSharedContext");
  }
  getSharedContext(_key: string): string | undefined {
    throw new Error("TODO: getSharedContext");
  }
  getAllContext(): Record<string, string> {
    throw new Error("TODO: getAllContext");
  }
  getCheckpointer(): MemorySaver {
    throw new Error("TODO: getCheckpointer");
  }
  async routeTask(_role: string, _prompt: string): Promise<string> {
    throw new Error(
      "TODO: routeTask - run the worker inside a real graph node",
    );
  }
  async runWorkflow(
    _steps: WorkflowStep[],
    _options?: { threadId?: string; routingProvider?: RoutingSeam },
  ): Promise<WorkflowResult> {
    throw new Error(
      "TODO: runWorkflow - compile and invoke a LangGraph supervisor",
    );
  }
}
