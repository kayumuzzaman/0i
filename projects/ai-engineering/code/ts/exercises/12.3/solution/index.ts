/**
 * Exercise 12.3, the reference solution: Matryoshka truncation.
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
 * `truncate` cuts the vector, `searchAt` ranks at that width, and
 * `recallCurve` walks the widths. The scoring is the shared layer's
 * `cosineSimilarity` and the measurement is the shared metrics module's
 * `recallAtK`: no private copy of either (R24, R25).
 */

import { readFileSync } from "node:fs";
import { type RankedQuery, recallAtK } from "../../../shared/metrics/index.ts";
import { cosineSimilarity } from "../../../shared/retrieval/index.ts";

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
export function truncate(vector: number[], dimensions: number): number[] {
  if (dimensions < 1) {
    throw new RangeError("dimensions must be at least 1");
  }
  if (dimensions > vector.length) {
    throw new RangeError(`the vector has only ${vector.length} dimensions`);
  }
  return vector.slice(0, dimensions);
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
  corpus: Corpus,
  dimensions: number,
  k = 5,
): SearchResult[] {
  if (k < 1) {
    throw new RangeError("k must be at least 1");
  }
  const results: SearchResult[] = [];
  for (const question of corpus.testQuestions) {
    const query = truncate(question.vector, dimensions);
    const scored: { score: number; id: string }[] = [];
    for (const document of corpus.documents) {
      scored.push({
        score: cosineSimilarity(query, truncate(document.vector, dimensions)),
        id: document.id,
      });
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    const ranked = scored.slice(0, k).map((entry) => entry.id);
    const relevant = [...question.relevant];
    const found = new Set(ranked.filter((id) => relevant.includes(id))).size;
    results.push({ id: question.id, ranked, relevant, found });
  }
  return results;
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
  corpus: Corpus,
  dimensions: number[],
  k = 5,
): CurvePoint[] {
  const curve: CurvePoint[] = [];
  for (const width of dimensions) {
    curve.push({
      dimensions: width,
      recallAtK: recallAt(corpus, width, k),
      bytes: corpus.documents.length * width * FLOAT32_BYTES,
    });
  }
  return curve;
}
