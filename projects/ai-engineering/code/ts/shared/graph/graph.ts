/**
 * Shared Graph Adapter (TypeScript track).
 *
 * A thin, typed layer over the real `@langchain/langgraph` runtime. Nothing in
 * this file re-implements a graph engine: state channels, reducers, edges,
 * checkpoints, interrupts, streaming and subgraphs are all executed by
 * LangGraph. The adapter only gives the book one stable, typed surface so a
 * chapter, a lab or a project can build a graph the same way in both tracks.
 *
 * The provider is *not* here. Model behaviour is injected at a typed seam by
 * the caller (see `shared/agents`), so a graph can run offline against a
 * recorded fixture with no network call and no model download.
 *
 * Language-level difference (harmless here): these `Annotation` defaults give
 * `status="running"` and `maxSteps=10` when those channels are absent, while
 * the Python twin's `last_value` channels read back as `status=""` and
 * `maxSteps=0`. Callers that depend on either set them explicitly in the input
 * state; no recorded chapter output depends on the defaults. Both tracks also
 * fail closed if `interrupt()` is reached without a checkpointer.
 */

import {
  Annotation,
  type BaseCheckpointSaver,
  Command,
  END,
  interrupt,
  MemorySaver,
  START,
  StateGraph,
  type StateSnapshot,
} from "@langchain/langgraph";
import type { AgentMessage } from "../agents/index.ts";

export type { StateSnapshot };
// LangGraph primitives are re-exported so a single import teaches the real API.
export { Annotation, Command, END, interrupt, START };

/** The subset of LangGraph's runnable config the book needs. */
export interface RunnableConfig {
  configurable?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Append reducer: parallel node updates accumulate instead of overwriting. */
export function appendMessages<T>(
  left: readonly T[] | undefined,
  right: readonly T[] | undefined,
): T[] {
  return [...(left ?? []), ...(right ?? [])];
}

/** Last-write-wins reducer for scalar channels. */
export function lastValue<T>(
  left: T | undefined,
  right: T | undefined,
): T | undefined {
  return right === undefined ? left : right;
}

/**
 * The book's typed state schema. `messages` uses an append reducer; every
 * scalar channel uses last-write-wins. These are real LangGraph channels.
 */
export const agentState = Annotation.Root({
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
  status: Annotation<string>({
    reducer: (left, right) => lastValue(left, right) ?? "running",
    default: () => "running",
  }),
  maxSteps: Annotation<number>({
    reducer: (left, right) => lastValue(left, right) ?? 10,
    default: () => 10,
  }),
});

export type AgentGraphState = typeof agentState.State;

/** The checkpointer interface every durable implementation must satisfy. */
export type GraphCheckpointer = BaseCheckpointSaver;

/**
 * Real in-memory checkpointer: LangGraph's own `MemorySaver` with a couple of
 * teaching conveniences. It implements the same `BaseCheckpointSaver`
 * interface a Postgres checkpointer implements, so swapping backends is a
 * one-line change at `compile({ checkpointer })`.
 */
export class MemoryCheckpointer extends MemorySaver {}

/** A compiled LangGraph app returned by `createGraph`.
 *
 * LangGraph's compiled type carries a dozen caller-defined generics; the book
 * keeps one permissive alias so a chapter, lab or exercise can pass its own
 * state shape to `invoke` without fighting the builder's inference.
 */
// biome-ignore lint/suspicious/noExplicitAny: compiled graph generics are caller-defined
export type CompiledAgentGraph = any;

export interface GraphDefinition {
  /** A LangGraph Annotation.Root (or any state definition LangGraph accepts). */
  // biome-ignore lint/suspicious/noExplicitAny: LangGraph state definitions are intentionally generic
  schema: any;
  /** Nodes; a node may return a partial state update or a `Command`. */
  // biome-ignore lint/suspicious/noExplicitAny: node state is defined by the caller's schema
  nodes: Record<string, (state: any) => any>;
  /** Fixed edges, including `[START, entry]` and `[last, END]` where useful. */
  edges: readonly (readonly [string, string])[];
  /** Conditional routers keyed by the node they leave. */
  // biome-ignore lint/suspicious/noExplicitAny: router state is defined by the caller's schema
  conditionalEdges?: Record<string, (state: any) => string>;
  /** First node after START. Defaults to the first key in `nodes`. */
  entry?: string;
  checkpointer?: GraphCheckpointer;
}

/**
 * Build and compile a real LangGraph graph.
 *
 * Subgraphs are supported because a compiled graph returned here is itself a
 * valid node action: pass one graph as a value in `nodes` to nest it.
 */
export function createGraph(definition: GraphDefinition): CompiledAgentGraph {
  // biome-ignore lint/suspicious/noExplicitAny: generic builder over caller-defined state
  const builder = new StateGraph(definition.schema as any);
  const names = Object.keys(definition.nodes);
  const entry = definition.entry ?? names[0];
  if (entry === undefined)
    throw new Error("createGraph needs at least one node");

  for (const [name, action] of Object.entries(definition.nodes)) {
    // biome-ignore lint/suspicious/noExplicitAny: generic node action
    builder.addNode(name, action as any);
  }
  // biome-ignore lint/suspicious/noExplicitAny: START is a LangGraph sentinel
  builder.addEdge(START as any, entry as any);
  for (const [from, to] of definition.edges) {
    // biome-ignore lint/suspicious/noExplicitAny: END is a LangGraph sentinel
    builder.addEdge(from as any, to as any);
  }
  for (const [from, router] of Object.entries(
    definition.conditionalEdges ?? {},
  )) {
    // biome-ignore lint/suspicious/noExplicitAny: generic router
    builder.addConditionalEdges(from as any, router as any);
  }
  return builder.compile({ checkpointer: definition.checkpointer });
}

/** A `RunnableConfig` addressed by thread id (and optionally a checkpoint id). */
export function threadConfig(
  threadId: string,
  checkpointId?: string,
): RunnableConfig {
  return {
    configurable: {
      thread_id: threadId,
      ...(checkpointId ? { checkpoint_id: checkpointId } : {}),
    },
  };
}

/** Checkpoint history for a thread, oldest first. */
export async function graphHistory(
  graph: CompiledAgentGraph,
  threadId: string,
): Promise<StateSnapshot[]> {
  const collected: StateSnapshot[] = [];
  for await (const snap of graph.getStateHistory(threadConfig(threadId))) {
    collected.push(snap);
  }
  return collected.reverse();
}

/** Resume an interrupted graph with a value delivered to `interrupt()`. */
export async function resumeGraph(
  graph: CompiledAgentGraph,
  threadId: string,
  value: unknown,
): Promise<AgentGraphState> {
  return (await graph.invoke(
    new Command({ resume: value }),
    threadConfig(threadId),
  )) as AgentGraphState;
}

/**
 * Time travel: fork a branch from the checkpoint left by `node` on `threadId`.
 * `updateState` creates a new child checkpoint and makes it the thread head;
 * `invoke(null, ...)` then continues from that node's successor.
 */
export async function forkFrom(
  graph: CompiledAgentGraph,
  threadId: string,
  node: string,
  values: Partial<AgentGraphState>,
): Promise<unknown> {
  const history = await graphHistory(graph, threadId);
  const checkpoint = [...history]
    .reverse()
    .find(
      (snap) =>
        (snap.values as Partial<AgentGraphState> | undefined)?.lastNode ===
        node,
    );
  if (!checkpoint)
    throw new Error(`No checkpoint for node ${node} in thread ${threadId}`);
  return graph.updateState(checkpoint.config, values, node);
}

/** Consume a real LangGraph stream into an array of `{ node, update }` events. */
export async function streamGraph(
  graph: CompiledAgentGraph,
  input: unknown,
  threadId: string,
  streamMode: "updates" | "values" = "updates",
): Promise<unknown[]> {
  const events: unknown[] = [];
  // biome-ignore lint/suspicious/noExplicitAny: stream input is caller-defined
  const stream = await graph.stream(input as any, {
    ...threadConfig(threadId),
    streamMode,
  });
  for await (const event of stream) events.push(event);
  return events;
}
