/**
 * Tests for the real shared graph adapter.
 *
 * Every test here exercises the installed LangGraph runtime: channels,
 * reducers, edges, interrupts, checkpoints, streams and subgraphs.
 */

import { describe, expect, it } from "vitest";
import {
  type AgentGraphState,
  agentState,
  appendMessages,
  Command,
  createGraph,
  END,
  forkFrom,
  graphHistory,
  interrupt,
  MemoryCheckpointer,
  resumeGraph,
  START,
  streamGraph,
  threadConfig,
} from "./index.ts";

interface Msg {
  role: string;
  content: string;
}

function buildLoop(checkpointer: MemoryCheckpointer) {
  let toolCalls = 0;
  return createGraph({
    schema: agentState,
    nodes: {
      agent: (state: AgentGraphState) => {
        const needsTool = state.messages.every((m) => m.role !== "tool");
        if (needsTool && toolCalls === 0) {
          toolCalls += 1;
          return {
            messages: [{ role: "assistant", content: "calling tool" }],
            lastNode: "agent",
            step: state.step + 1,
          };
        }
        const tool = [...state.messages]
          .reverse()
          .find((m) => m.role === "tool");
        return {
          messages: [
            { role: "assistant", content: `answer:${tool?.content ?? "none"}` },
          ],
          lastNode: "agent",
          step: state.step + 1,
        };
      },
      tools: (state: AgentGraphState) => ({
        messages: [{ role: "tool", content: "recorded-value" }],
        lastNode: "tools",
        step: state.step + 1,
      }),
    },
    edges: [["tools", "agent"]],
    conditionalEdges: {
      agent: (state: AgentGraphState) =>
        state.messages.at(-1)?.content === "calling tool" ? "tools" : END,
    },
    checkpointer,
  });
}

describe("shared graph adapter (real LangGraph)", () => {
  it("appendMessages is a real reducer, not overwrite", () => {
    expect(
      appendMessages(
        [{ role: "user", content: "a" }],
        [{ role: "user", content: "b" }],
      ),
    ).toHaveLength(2);
  });

  it("runs nodes, conditional edges and the message reducer", async () => {
    const graph = buildLoop(new MemoryCheckpointer());
    const out = (await graph.invoke(
      { messages: [{ role: "user", content: "question" }] },
      threadConfig("run-1"),
    )) as AgentGraphState;
    expect(out.messages.map((m: Msg) => m.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
    ]);
    expect(out.messages.at(-1)?.content).toBe("answer:recorded-value");
    expect(out.step).toBe(3);
  });

  it("interrupt pauses and Command(resume) delivers the value from the checkpoint", async () => {
    const saver = new MemoryCheckpointer();
    const seen: unknown[] = [];
    const graph = createGraph({
      schema: agentState,
      nodes: {
        gate: (state: AgentGraphState) => {
          const decision = interrupt({ question: "approve?" });
          seen.push(decision);
          return {
            messages: [
              { role: "assistant", content: `decision:${String(decision)}` },
            ],
            lastNode: "gate",
            step: state.step + 1,
          };
        },
      },
      edges: [],
      checkpointer: saver,
    });
    const paused = (await graph.invoke(
      {},
      threadConfig("interrupt-1"),
    )) as AgentGraphState;
    expect(
      (paused as unknown as { __interrupt__?: unknown[] }).__interrupt__,
    ).toHaveLength(1);
    expect(seen).toHaveLength(0);

    const resumed = (await resumeGraph(graph, "interrupt-1", {
      approved: true,
    })) as AgentGraphState;
    expect(seen).toEqual([{ approved: true }]);
    expect(resumed.messages.at(-1)?.content).toBe("decision:[object Object]");
    const history = await graphHistory(graph, "interrupt-1");
    expect(history.length).toBeGreaterThanOrEqual(3);
  });

  it("streams real node updates", async () => {
    const graph = buildLoop(new MemoryCheckpointer());
    const events = await streamGraph(
      graph,
      { messages: [{ role: "user", content: "stream me" }] },
      "stream-1",
    );
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(events)).toContain('"tools"');
  });

  it("supports subgraphs as node actions", async () => {
    const inner = createGraph({
      schema: agentState,
      nodes: {
        inner: (state: AgentGraphState) => ({
          messages: [{ role: "assistant", content: "inner" }],
          lastNode: "inner",
          step: state.step + 1,
        }),
      },
      edges: [],
    });
    const outer = createGraph({
      schema: agentState,
      nodes: {
        prepare: (state: AgentGraphState) => ({
          lastNode: "prepare",
          step: state.step + 1,
        }),
        // A compiled graph is a valid node action at runtime.
        inner: inner as unknown as (
          state: AgentGraphState,
        ) => Partial<AgentGraphState>,
      },
      edges: [
        ["prepare", "inner"],
        ["inner", END],
      ],
    });
    const out = (await outer.invoke(
      {},
      threadConfig("subgraph-1"),
    )) as AgentGraphState;
    expect(out.messages.map((m: Msg) => m.content)).toEqual(["inner"]);
    expect(out.lastNode).toBe("inner");
  });

  it("MUTATION: forking a checkpoint changes the resumed answer (resume reads real state)", async () => {
    const graph = buildLoop(new MemoryCheckpointer());
    await graph.invoke(
      { messages: [{ role: "user", content: "q" }] },
      threadConfig("fork-1"),
    );
    const before = await graphHistory(graph, "fork-1");
    const toolCheckpoint = [...before]
      .reverse()
      .find((snap) => (snap.values as AgentGraphState).lastNode === "tools");
    expect(toolCheckpoint).toBeDefined();

    await forkFrom(graph, "fork-1", "tools", {
      messages: [{ role: "tool", content: "mutated-value" }],
      lastNode: "tools",
    });
    const branched = (await graph.invoke(
      null,
      threadConfig("fork-1"),
    )) as AgentGraphState;
    expect(branched.messages.at(-1)?.content).toBe("answer:mutated-value");
  });

  it("MUTATION: a graph compiled without a checkpointer has no history to resume", async () => {
    const graph = createGraph({
      schema: agentState,
      nodes: {
        gate: () => {
          interrupt({ question: "approve?" });
          return { lastNode: "gate" };
        },
      },
      edges: [],
    });
    await expect(graph.invoke({}, threadConfig("no-saver"))).rejects.toThrow();
    await expect(graphHistory(graph, "no-saver")).rejects.toThrow(
      /checkpointer/i,
    );
  });

  it("START and END are real LangGraph sentinels", () => {
    expect(START).toBe("__start__");
    expect(END).toBe("__end__");
    expect(typeof Command).toBe("function");
  });
});
