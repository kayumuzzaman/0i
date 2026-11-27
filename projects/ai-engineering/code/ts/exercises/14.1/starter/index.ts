/**
 * Exercise 14.1 · change the chunk size and watch the citation move.
 *
 * Lab 14 retrieves documents, cuts them into chunks and hands the chunks to
 * the model as the context. The chunk size is the one knob that changes what
 * the model actually sees, and this exercise is about what that costs.
 *
 * The claim the exercise makes is a two-part one, and both halves are
 * measured here:
 *
 * 1. **Document recall does not move.** The retrieval ranks *documents*, so
 *    the chunk size cannot change which documents come back. Recall@k is a
 *    property of the ranking, not of the cut.
 * 2. **Evidence coverage does move.** The chunk the model is handed is the
 *    *first* chunk of the retrieved document, and a smaller chunk holds less
 *    text. When the sentence that answers the question falls outside the
 *    first chunk, the answer is gone even though the right document is still
 *    at the top of the ranking. This is the failure RAG systems have that a
 *    document-level metric cannot see.
 *
 * Both are measured on the **held-out test split** of the 100 Kestrel
 * questions, the same twelve questions Lab 14 measures on, and with the
 * shared retrieval layer's chunker (`chunk`, from
 * `code/ts/shared/retrieval/`) and the shared measurement layer's
 * `retrievalMetrics` -- never a private copy.
 *
 * **YOUR CHANGE:** implement `chunkSizeReport` and `compareChunkSizes`.
 *
 * The starter throws an `Error` everywhere, and it throws it from the
 * function bodies, so a reader who has not done the work yet sees the
 * exercise's own TODO rather than an import error.
 *
 * The Python twin is `code/py/exercises/14.1/starter/index.py` and the two
 * agree name for name and value for value.
 */

import { readFileSync } from "node:fs";

import {
  type RetrievalMetrics,
  retrievalMetrics,
} from "../../../shared/metrics/index.ts";
import {
  buildCorpusIndex,
  type Chunk,
  chunk,
  embed,
  loadCorpus,
  retrieve,
} from "../../../shared/retrieval/index.ts";

/** One question's row of the report. */
export type ChunkSizeRow = {
  /** The question's id. */
  id: string;
  /** The question's text. */
  text: string;
  /** The document ids the retrieval returned, best first. */
  ranked: string[];
  /** The document ids a person wrote down as the ones that answer it. */
  relevantDocIds: string[];
  /** True when a relevant document is in the first `k` results. */
  documentHit: boolean;
  /** The chunk the model would be handed for the best retrieved document. */
  citationChunkId: string | null;
  /** The text of that chunk. */
  citationText: string;
  /** True when the evidence quote is inside that chunk. */
  evidenceInCitation: boolean;
};

/** The whole report for one chunk size. */
export type ChunkSizeReport = {
  /** The chunk size the report was made at. */
  chunkSize: number;
  /** The overlap the report was made at. */
  overlap: number;
  /** How many results the retrieval kept. */
  k: number;
  /** The document-level metric: does the right document come back? */
  documentRecall: RetrievalMetrics;
  /** Of the questions whose right document came back, how many had the evidence in the handed chunk. */
  evidenceCoverage: number;
  /** How many questions there were. */
  questionCount: number;
  /** One row per question, in the test split's order. */
  rows: ChunkSizeRow[];
};

/** The chunk size the lab cuts documents at. */
export const DEFAULT_CHUNK_SIZE = 400;

/** The overlap the lab cuts documents at. */
export const DEFAULT_OVERLAP = 80;

/** How many documents the retrieval keeps. */
export const DEFAULT_K = 3;

const QUESTIONS_FILE = new URL(
  "../../../../shared/kestrel/full/questions.jsonl",
  import.meta.url,
);

/**
 * The Kestrel questions' own evidence quote.
 *
 * The quote is a verbatim span of the source document, written down by a
 * person. It is what a correct answer has to be findable in, so it is what
 * this exercise measures coverage against. It is read from the full dataset
 * directly, bypassing the retrieval layer on purpose: the retrieval layer's
 * corpus carries no answer field at all, so it cannot leak what it never
 * loads.
 */
export function loadEvidenceQuotes(): Map<string, string> {
  const text = readFileSync(QUESTIONS_FILE, "utf8");
  const quotes = new Map<string, string>();
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const row = JSON.parse(trimmed) as {
      id: string;
      evidence?: { quote?: string }[];
    };
    const quote = row.evidence?.[0]?.quote;
    if (quote) quotes.set(row.id, quote);
  }
  return quotes;
}

/**
 * The report for one chunk size.
 *
 * - `chunkSize` and `overlap` are the shared chunker's options. An overlap at
 *   or above the chunk size raises a `RangeError`, because the window would
 *   never advance.
 * - The retrieval is the shared layer's: embed the question, search the
 *   corpus index, keep the top `k`.
 * - The document-level metric is the shared `retrievalMetrics` over the
 *   twelve held-out test questions.
 * - The citation is the **first** chunk of the **best** retrieved document,
 *   which is what Lab 14 hands the model.
 * - `evidenceCoverage` counts the questions whose first chunk carries the
 *   evidence quote.
 */
export function chunkSizeReport(
  chunkSize: number = DEFAULT_CHUNK_SIZE,
  overlap: number = DEFAULT_OVERLAP,
  k: number = DEFAULT_K,
): ChunkSizeReport {
  void [chunkSize, overlap, k];
  throw new Error(
    "Implement exercise 14.1 chunkSizeReport: retrieve with the shared " +
      "retrieve, cut with the shared chunk, and measure with the shared " +
      "retrievalMetrics",
  );
}

/**
 * The report at several chunk sizes, so they can be compared side by side.
 *
 * The sizes are given in ascending order and the report keeps that order.
 */
export function compareChunkSizes(
  sizes: number[] = [400, 200, 120, 100],
  overlap: number = DEFAULT_OVERLAP,
  k: number = DEFAULT_K,
): ChunkSizeReport[] {
  void [sizes, overlap, k];
  throw new Error("Implement exercise 14.1 compareChunkSizes");
}

export type { Chunk, RetrievalMetrics };
// Keep the imports the reader needs visible in the starter: the shared
// chunker, the shared retrieval and the shared metrics are the tools.
export {
  buildCorpusIndex,
  chunk,
  embed,
  loadCorpus,
  retrievalMetrics,
  retrieve,
};
