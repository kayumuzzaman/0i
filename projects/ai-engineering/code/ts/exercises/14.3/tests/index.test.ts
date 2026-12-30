import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Index from "../solution/index.ts";

const target = await load<typeof Index>("index");

/**
 * Exercise 14.3's tests. The Python twin is in `code/py/exercises/14.3/tests/`.
 *
 * The graph is exercised through the state it produces, so the tests read
 * the trace: the nodes it ran, in order, and how many times it retrieved.
 */

const QUESTION = target.REPLIES[0]?.question ?? "";

it("the graph starts with an empty state and the question", async () => {
  const state = target.initialState(QUESTION);
  expect(state.question).toBe(QUESTION);
  expect(state.retrieved).toEqual([]);
  expect(state.citations).toEqual([]);
  expect(state.enough).toBe(false);
  expect(state.attempts).toBe(0);
  expect(state.answer).toBe("");
  expect(state.trace).toEqual([]);
});

it("the retrieve node fills the state and counts the attempt", async () => {
  const state = target.initialState(QUESTION);
  const update = target.retrieveNode(state, 3);
  expect(update.retrieved).toHaveLength(3);
  expect(update.citations).toHaveLength(3);
  expect(update.attempts).toBe(1);
  expect(update.citations?.[0]?.chunkId).toBe("KES-DOC-028-0");
  expect(update.trace?.[0]?.node).toBe("retrieve");
});

it("the grade node decides whether the documents are good enough", async () => {
  const state = target.initialState(QUESTION);
  const retrieved = target.retrieveNode(state, 3);
  const filled = { ...state, ...retrieved } as typeof state;

  // The best document for this question scores 0.310087.
  const good = target.gradeNode(filled, 0.3);
  expect(good.enough).toBe(true);
  // The node appends its step to the trace the retrieve node left.
  expect(good.trace?.map((step) => step.node)).toEqual(["retrieve", "grade"]);

  const bad = target.gradeNode(filled, 0.9);
  expect(bad.enough).toBe(false);
});

it("the conditional edge sends a good retrieval to generate and a bad one back to retrieve", async () => {
  const state = target.initialState(QUESTION);
  const filled = { ...state, ...target.retrieveNode(state, 3) } as typeof state;

  const enough = {
    ...filled,
    ...target.gradeNode(filled, 0.3),
  } as typeof state;
  expect(target.gradeEdge(enough, 2)).toBe("generate");

  const notEnough = {
    ...filled,
    ...target.gradeNode(filled, 0.9),
  } as typeof state;
  expect(target.gradeEdge(notEnough, 2)).toBe("retrieve");

  // With no attempts left, the graph stops retrying, and generate says that it gave up.
  const spent = { ...notEnough, attempts: 2 } as typeof state;
  expect(target.gradeEdge(spent, 2)).toBe("generate");
});

it("the graph runs retrieve -> grade -> generate when the retrieval is good", async () => {
  const state = target.runGraph(QUESTION, { minScore: 0.3 });
  expect(state.trace.map((step) => step.node)).toEqual([
    "retrieve",
    "grade",
    "generate",
  ]);
  expect(state.attempts).toBe(1);
  expect(state.enough).toBe(true);
  expect(state.answer.length).toBeGreaterThan(0);
  expect(state.citations).toHaveLength(3);
});

it("the graph retries when the retrieval is not good enough, and the loop is bounded", async () => {
  const state = target.runGraph(QUESTION, { minScore: 0.9, maxAttempts: 2 });
  expect(state.trace.map((step) => step.node)).toEqual([
    "retrieve",
    "grade",
    "retrieve",
    "grade",
    "generate",
  ]);
  expect(state.attempts).toBe(2);
  expect(state.enough).toBe(false);
  // It ends in an honest failure: no answer built from documents that were not good enough.
  expect(state.answer).toBe(target.NO_ANSWER);
  expect(state.trace.at(-1)?.detail).toBe("gave up after 2 attempts");
});

it("the graph can use every attempt it was given", async () => {
  const state = target.runGraph(QUESTION, { minScore: 0.9, maxAttempts: 5 });
  expect(state.attempts).toBe(5);
  expect(state.answer).toBe(target.NO_ANSWER);
});

it("one attempt means one retrieval", async () => {
  const state = target.runGraph(QUESTION, { minScore: 0.9, maxAttempts: 1 });
  expect(state.attempts).toBe(1);
  expect(state.trace.map((step) => step.node)).toEqual([
    "retrieve",
    "grade",
    "generate",
  ]);
});

it("the graph's table has the three nodes and the two kinds of edge", async () => {
  const graph = target.buildGraph(3, 0.3, 2);
  expect(Object.keys(graph.nodes).sort()).toEqual([
    "generate",
    "grade",
    "retrieve",
  ]);
  expect(graph.edges).toEqual([{ from: "retrieve", to: "grade" }]);
  expect(graph.conditionalEdges).toHaveLength(1);
  expect(graph.conditionalEdges[0]?.from).toBe("grade");
});

it("a question nobody recorded is an error, not a guess", async () => {
  expect(() => target.runGraph("a question nobody recorded")).toThrow(
    /no recording/,
  );
});
