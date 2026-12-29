/** Tests for the real Chapter 19 graph example (LangGraph runtime). */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import {
  graphHistory,
  MemoryCheckpointer,
  threadConfig,
} from "../../shared/graph/index.ts";
import {
  createCacheGraph,
  main,
  type RecordedTurn,
  RecordedTurnProvider,
} from "./graph.ts";

const TURNS: readonly RecordedTurn[] = [
  {
    content: "I need to check cluster metrics.",
    toolCalls: [{ name: "query_metrics", args: { metric: "cache_hit_ratio" } }],
  },
  { content: "Kestrel cache hit ratio is {value} across 8 gateway nodes." },
];

it("recorded provider is a typed seam that exhausts its fixtures", () => {
  const provider = new RecordedTurnProvider([{ content: "one" }]);
  expect(provider.nextTurn().content).toBe("one");
  expect(() => provider.nextTurn()).toThrow(/ran out of turns/);
});

it("real graph executes the tool loop through recorded turns", async () => {
  const saver = new MemoryCheckpointer();
  const graph = createCacheGraph(saver, TURNS);
  const out = (await graph.invoke(
    { messages: [{ role: "user", content: "Check metrics" }] },
    threadConfig("test-run"),
  )) as { messages: { content: string }[]; step: number };
  expect(out.step).toBe(3);
  expect(out.messages).toHaveLength(4);
  expect(out.messages.at(-1)?.content).toContain("94.2%");

  const history = (await graphHistory(graph, "test-run")).filter(
    (snap) => (snap.values as { lastNode?: string }).lastNode,
  );
  expect(history).toHaveLength(3);
  expect(
    history.map((snap) => (snap.values as { lastNode: string }).lastNode),
  ).toEqual(["agent", "tools", "agent"]);
});

it("graph.ts output matches the recorded graph.txt", async () => {
  const recorded = readFileSync(
    resolve(import.meta.dirname, "graph.txt"),
    "utf8",
  );
  const lines: string[] = [];
  const originalLog = console.log;
  console.log = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  try {
    await main();
  } finally {
    console.log = originalLog;
  }
  expect(lines.join("\n").trim()).toBe(recorded.trim());
});

it("the hand-built graph runtime matches its recording and the Python track", async () => {
  const { main } = await import("./minigraph.ts");
  const ts = readFileSync(
    new URL("./minigraph.txt", import.meta.url),
    "utf-8",
  ).trim();
  const py = readFileSync(
    new URL("../../../py/examples/19/minigraph.txt", import.meta.url),
    "utf-8",
  ).trim();
  expect((await main()).join("\n")).toBe(ts);
  expect(py).toBe(ts);
});
