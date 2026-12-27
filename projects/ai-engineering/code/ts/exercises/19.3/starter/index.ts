/**
 * Exercise 19.3 Starter: real index-free vs vector comparison in a graph.
 *
 * TODO:
 * 1. `vectorSearch` — embed the query and each document's text (not its id)
 *    with shared/retrieval, rank by cosine similarity and return the top k.
 * 2. `compareSearchStrategies` — report whether each strategy found the target:
 *    grep among its matches, vector search in its top k.
 * 3. `buildSearchGraph` — wire grep -> vector -> compare in a real graph.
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
      if (id.includes(term)) hitCount += 5;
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
  void query;
  void documents;
  void k;
  void embed;
  void cosineSimilarity;
  throw new Error("TODO: implement vectorSearch in the starter");
}

export function compareSearchStrategies(
  query: string,
  documents: readonly DocumentRecord[],
  targetId: string,
  k = 1,
): ComparisonReport {
  void query;
  void documents;
  void targetId;
  void k;
  throw new Error("TODO: implement compareSearchStrategies in the starter");
}

export function buildSearchGraph() {
  void searchState;
  void createGraph;
  void END;
  throw new Error("TODO: implement buildSearchGraph in the starter");
}

export async function runComparison(
  query: string,
  documents: readonly DocumentRecord[],
  targetId: string,
): Promise<ComparisonReport> {
  void query;
  void documents;
  void targetId;
  throw new Error("TODO: implement runComparison in the starter");
}
