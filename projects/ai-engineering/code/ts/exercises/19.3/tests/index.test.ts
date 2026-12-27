/** Exercise 19.3 tests: both search strategies really execute in a graph. */

import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Exercise from "../solution/index.ts";

const ex = await load<typeof Exercise>("index");

const corpus = [
  {
    id: "KES-DOC-001",
    text: "Workspace access permissions and tenant isolation guidelines.",
  },
  {
    id: "KES-DOC-002",
    text: "Relay webhook retry failure and task deduplication.",
  },
  {
    id: "KES-DOC-003",
    text: "Billing tier calculation for enterprise platform usage.",
  },
];

describe("Exercise 19.3: index-free vs vector search", () => {
  it("finds the exact document with a real grep scan", () => {
    const results = ex.indexFreeGrepSearch("tenant isolation", corpus);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toBe("KES-DOC-001");
  });

  it("embeds and ranks documents with the shared retrieval layer", () => {
    const results = ex.vectorSearch("webhook retry", corpus, 3);
    expect(results).toHaveLength(3);
    expect(results[0].id).toBe("KES-DOC-002");
    // k is 1 unless the caller asks for more.
    expect(ex.vectorSearch("webhook retry", corpus)).toEqual([results[0]]);
  });

  it("reports a miss when the target is not in the top k of the vector search", () => {
    const id = "KES-DOC-002";
    // The id is in no document's text, so the identifier's vector scores 0
    // against every document and the top 1 is not the target.
    const top = ex.vectorSearch(id, corpus)[0];
    expect(top.id).not.toBe(id);
    expect(top.score).toBe(0);
    const report = ex.compareSearchStrategies(id, corpus, id);
    expect(report.vectorRecall).toBe(0);
    expect(report.grepRecall).toBe(1);
    expect(report.recommendedApproach).toBe("grep");
    // With k as large as the corpus, no search can miss.
    expect(
      ex.compareSearchStrategies(id, corpus, id, corpus.length).vectorRecall,
    ).toBe(1);
  });

  it("measured report prefers grep for exact identifiers", async () => {
    const report = await ex.runComparison("KES-DOC-002", corpus, "KES-DOC-002");
    expect(report.exactIdentifierFound).toBe(true);
    expect(report.grepRecall).toBe(1);
    expect(report.vectorRecall).toBe(0);
    expect(report.recommendedApproach).toBe("grep");
  });

  it("MUTATION: a query that both strategies find changes the recommendation", async () => {
    const report = await ex.runComparison(
      "webhook retry failure",
      corpus,
      "KES-DOC-002",
    );
    expect(report.vectorRecall).toBe(1);
    expect(report.grepRecall).toBe(1); // the document text matches too
    expect(report.recommendedApproach).toBe("hybrid");
  });

  it("graph visits grep, vector and compare in order", async () => {
    const graph = ex.buildSearchGraph();
    const out = (await graph.invoke({
      query: "billing tier",
      documents: corpus,
      targetId: "KES-DOC-003",
      trace: [],
    })) as Exercise.SearchState;
    expect(out.trace).toEqual(["grep", "vector", "compare"]);
    expect(out.report).toBeDefined();
  });
});
