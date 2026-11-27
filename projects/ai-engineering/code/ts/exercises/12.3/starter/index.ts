/**
 * Exercise 12.3: Matryoshka truncation.
 *
 * Some embedding models are trained so that the **first** `d` dimensions of
 * their vector are, on their own, a good embedding of the text. The shape is
 * named after the Russian nesting dolls: the big vector contains the small
 * one, which contains a smaller one still. Take the first 64 dimensions of a
 * 384-dimensional vector and you still have a usable vector -- just a smaller
 * one, and four times less to store.
 *
 * That is the trade this exercise measures. The vectors are the book's own,
 * produced by the pinned model and shipped in
 * `code/shared/kestrel/full/embeddings.json`, so nothing is downloaded and
 * nothing is embedded here.
 *
 * YOUR CHANGE: implement `truncate`, `searchAt` and `recallCurve`.
 *
 * - `truncate` takes the first `d` dimensions of a vector.
 * - `searchAt` ranks the documents against one question at `d` dimensions
 *   and says how many of that question's relevant documents the top `k`
 *   holds.
 * - `recallCurve` walks a list of dimension counts and reports the
 *   recall@`k` and the bytes at each one.
 *
 * Use the shared layer's `cosineSimilarity` for the scoring and the shared
 * metrics module's `recallAtK` for the measurement -- do not write your own
 * similarity or your own recall.
 */

import { readFileSync } from "node:fs";
import { type RankedQuery, recallAtK } from "../../../shared/metrics/index.ts";

const EMBEDDINGS_FILE = new URL(
  "../../../../shared/kestrel/full/embeddings.json",
  import.meta.url,
);

const QUESTIONS_FILE = new URL(
  "../../../../shared/kestrel/full/questions.jsonl",
  import.meta.url,
);

/** Bytes per dimension for an ordinary 32-bit float vector. */
export const FLOAT32_BYTES = 4;

export type CorpusEntry = {
  id: string;
  vector: number[];
};

export type CorpusQuestion = {
  id: string;
  vector: number[];
  relevant: string[];
};

export type Corpus = {
  documents: CorpusEntry[];
  questions: CorpusEntry[];
  testQuestions: CorpusQuestion[];
};

export type SearchResult = {
  id: string;
  ranked: string[];
  relevant: string[];
  found: number;
};

export type CurvePoint = {
  dimensions: number;
  recallAtK: number;
  bytes: number;
};

/**
 * The shipped corpus: the documents, the questions and the test split.
 *
 * The documents and the questions come from the pinned model's vectors in
 * `embeddings.json`; the relevance labels and the split come from
 * `questions.jsonl`. Only the `test` split is returned in `testQuestions`: a
 * measurement on the training split is not a result.
 */
export function loadCorpus(): Corpus {
  const payload = JSON.parse(readFileSync(EMBEDDINGS_FILE, "utf8")) as {
    records: { kind: string; id: string; vector: number[] }[];
  };
  const documents: CorpusEntry[] = payload.records
    .filter((row) => row.kind === "documents")
    .map((row) => ({ id: row.id, vector: row.vector }));
  const vectors = new Map(
    payload.records
      .filter((row) => row.kind === "questions")
      .map((row) => [row.id, row.vector]),
  );
  const allQuestions: CorpusQuestion[] = [];
  const testQuestions: CorpusQuestion[] = [];
  const source = readFileSync(QUESTIONS_FILE, "utf8");
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const row = JSON.parse(trimmed) as {
      id: string;
      split: string;
      relevant_doc_ids: string[];
    };
    const vector = vectors.get(row.id);
    if (vector === undefined) continue;
    const question: CorpusQuestion = {
      id: row.id,
      vector,
      relevant: [...row.relevant_doc_ids],
    };
    allQuestions.push(question);
    if (row.split === "test") testQuestions.push(question);
  }
  return {
    documents,
    questions: allQuestions.map((question) => ({
      id: question.id,
      vector: question.vector,
    })),
    testQuestions,
  };
}

/**
 * The first `dimensions` dimensions of `vector`.
 *
 * Throws a `RangeError` for a `dimensions` below 1 or above the vector's own
 * length.
 */
export function truncate(_vector: number[], _dimensions: number): number[] {
  // TODO: return vector.slice(0, dimensions), refusing a bad dimension count.
  throw new Error("not implemented yet: truncate the vector");
}

/**
 * Every held-out question, ranked at `dimensions`, and how many of its
 * relevant documents the top `k` holds.
 *
 * The ranking is by descending cosine similarity, with the document id in
 * ascending order as the tie-break, so two runs give the same list.
 *
 * Throws a `RangeError` for a `k` below 1.
 */
export function searchAt(
  _corpus: Corpus,
  _dimensions: number,
  _k = 5,
): SearchResult[] {
  // TODO: truncate the question and every document to `dimensions`, score
  // them with the shared cosineSimilarity, rank them, and count how many
  // of each question's relevant documents the top k holds.
  throw new Error("not implemented yet: search at a width");
}

/**
 * The recall@`k` of the held-out split at `dimensions`.
 *
 * Uses the shared metrics module's `recallAtK`.
 */
export function recallAt(corpus: Corpus, dimensions: number, k = 5): number {
  const queries: RankedQuery[] = searchAt(corpus, dimensions, k).map(
    (entry) => ({ ranked: entry.ranked, relevant: entry.relevant }),
  );
  return recallAtK(queries, k);
}

/**
 * The recall@`k` and the storage cost at each width.
 *
 * The bytes are the whole corpus at 4 bytes per dimension:
 * `40 documents x dimensions x 4`.
 */
export function recallCurve(
  _corpus: Corpus,
  _dimensions: number[],
  _k = 5,
): CurvePoint[] {
  // TODO: for each width, measure the recall and work out the bytes.
  throw new Error("not implemented yet: the curve");
}
