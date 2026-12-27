/**
 * Exercise 19.3: index-free search vs vector search on a REAL LangGraph graph.
 *
 * Both strategies are genuinely executed: grep scans the caller's documents;
 * vector search embeds the query and each document with the shared retrieval
 * layer and ranks by cosine similarity. The report says whether each strategy
 * found the labelled target: grep among the documents that match, vector search
 * in its top k. A vector search has a score for every document, so without a k
 * it would always "find" the target.
 */

import { Annotation, createGraph, END } from "../../../shared/graph/index.ts";
import { cosineSimilarity, embed } from "../../../shared/retrieval/index.ts";

export interface DocumentRecord {
  id: string;
  text: string;
}
export interface SearchMatch {
  id: string;
  score: number;
}
/** One document is labelled, so each recall is 1 (found) or 0 (missed). */
export interface ComparisonReport {
  grepRecall: number;
  vectorRecall: number;
  exactIdentifierFound: boolean;
  recommendedApproach: "grep" | "vector" | "hybrid";
}

export interface SearchState {
  query: string;
  documents: DocumentRecord[];
  targetId: string;
  grepMatches: SearchMatch[];
  vectorMatches: SearchMatch[];
  report?: ComparisonReport;
  trace: string[];
}

const searchState = Annotation.Root({
  query: Annotation<string>({ reducer: (_l, r) => r, default: () => "" }),
  documents: Annotation<DocumentRecord[]>({
    reducer: (_l, r) => r,
    default: () => [],
  }),
  targetId: Annotation<string>({ reducer: (_l, r) => r, default: () => "" }),
  grepMatches: Annotation<SearchMatch[]>({
    reducer: (_l, r) => r,
    default: () => [],
  }),
  vectorMatches: Annotation<SearchMatch[]>({
    reducer: (_l, r) => r,
    default: () => [],
  }),
  report: Annotation<ComparisonReport | undefined>({
    reducer: (l, r) => r ?? l,
  }),
  trace: Annotation<string[]>({
    reducer: (l, r) => [...(l ?? []), ...(r ?? [])],
    default: () => [],
  }),
});

export function indexFreeGrepSearch(
  query: string,
  documents: readonly DocumentRecord[],
): SearchMatch[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);
  const matches: SearchMatch[] = [];
  for (const doc of documents) {
    const text = doc.text.toLowerCase();
    const id = doc.id.toLowerCase();
    let hitCount = 0;
    for (const term of terms) {
      if (id.includes(term)) hitCount += 5; // exact identifier bonus
      if (text.includes(term)) hitCount += 1;
    }
    if (hitCount > 0) matches.push({ id: doc.id, score: hitCount });
  }
  return matches.sort((a, b) => b.score - a.score);
}

export function vectorSearch(
  query: string,
  documents: readonly DocumentRecord[],
  k = 1,
): SearchMatch[] {
  // Only the document's text is embedded. Its id is metadata, which is what
  // grep is for: a hashed bag of words of "KES-DOC-002" shares no word with
  // any document's text, so it scores 0 against all of them and the top k is
  // no answer at all.
  const queryVector = embed(query);
  return documents
    .map((doc) => ({
      id: doc.id,
      score: cosineSimilarity(queryVector, embed(doc.text)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export function compareSearchStrategies(
  query: string,
  documents: readonly DocumentRecord[],
  targetId: string,
  k = 1,
): ComparisonReport {
  const grepMatches = indexFreeGrepSearch(query, documents);
  const vectorMatches = vectorSearch(query, documents, k);
  const foundGrep = grepMatches.some((m) => m.id === targetId);
  const foundVector = vectorMatches.some((m) => m.id === targetId);
  const exactIdQuery = /^[A-Z]{3}-[A-Z0-9-]+$/i.test(query.trim());

  let recommendedApproach: ComparisonReport["recommendedApproach"];
  if (foundGrep && !foundVector) recommendedApproach = "grep";
  else if (foundVector && !foundGrep) recommendedApproach = "vector";
  else if (exactIdQuery) recommendedApproach = "grep";
  else recommendedApproach = "hybrid";

  return {
    grepRecall: foundGrep ? 1 : 0,
    vectorRecall: foundVector ? 1 : 0,
    exactIdentifierFound: foundGrep,
    recommendedApproach,
  };
}

/** Real graph: each strategy is a node and the measured report is a node. */
export function buildSearchGraph() {
  return createGraph({
    schema: searchState,
    nodes: {
      grep: (state: SearchState) => ({
        grepMatches: indexFreeGrepSearch(state.query, state.documents),
        trace: ["grep"],
      }),
      vector: (state: SearchState) => ({
        vectorMatches: vectorSearch(state.query, state.documents),
        trace: ["vector"],
      }),
      compare: (state: SearchState) => ({
        report: compareSearchStrategies(
          state.query,
          state.documents,
          state.targetId,
        ),
        trace: ["compare"],
      }),
    },
    edges: [
      ["grep", "vector"],
      ["vector", "compare"],
      ["compare", END],
    ],
    entry: "grep",
  });
}

export async function runComparison(
  query: string,
  documents: readonly DocumentRecord[],
  targetId: string,
): Promise<ComparisonReport> {
  const graph = buildSearchGraph();
  const out = (await graph.invoke({
    query,
    documents: [...documents],
    targetId,
    trace: [],
  })) as SearchState;
  return out.report as ComparisonReport;
}
