/**
 * EXAMPLE: Matryoshka truncation, and what it costs you.
 *
 * Some embedding models are trained so that the **first** `d` dimensions of
 * their vector are, on their own, a good embedding of the text. Take the
 * first 64 dimensions of a 384-dimensional vector and you still have a usable
 * vector -- just a smaller one, and a quarter of the storage.
 *
 * This example measures the trade on the book's own held-out split: the 12
 * Kestrel questions in the `test` split, the 40 Kestrel documents, and the
 * pinned model's 384-dimensional vectors, all shipped. The scoring is the
 * shared layer's `cosineSimilarity` and the measurement is the shared
 * metrics module's `recallAtK` -- no private copy of either.
 *
 * Run it:
 *
 *   pnpm exec tsx examples/12/matryoshka.ts
 *
 * The Python twin is `code/py/examples/12/matryoshka.py`; the two print the
 * same lines, so the recording in `matryoshka.txt` holds for both.
 */
import { readFileSync } from "node:fs";
import { type RankedQuery, recallAtK } from "../../shared/metrics/index.ts";
import { cosineSimilarity } from "../../shared/retrieval/index.ts";

const EMBEDDINGS_FILE = new URL(
  "../../../shared/kestrel/full/embeddings.json",
  import.meta.url,
);

const QUESTIONS_FILE = new URL(
  "../../../shared/kestrel/full/questions.jsonl",
  import.meta.url,
);

const WIDTHS = [384, 256, 128, 96, 64, 32, 16, 8];
const K = 5;
/** Bytes per dimension for an ordinary 32-bit float vector. */
const FLOAT32_BYTES = 4;

type Question = { id: string; vector: number[]; relevant: string[] };

/** The held-out questions and their vectors, from the shipped files. */
function loadTestQuestions(): Question[] {
  const payload = JSON.parse(readFileSync(EMBEDDINGS_FILE, "utf8")) as {
    records: { kind: string; id: string; vector: number[] }[];
  };
  const vectors = new Map(
    payload.records
      .filter((row) => row.kind === "questions")
      .map((row) => [row.id, row.vector]),
  );
  const questions: Question[] = [];
  const source = readFileSync(QUESTIONS_FILE, "utf8");
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const row = JSON.parse(trimmed) as {
      id: string;
      split: string;
      relevant_doc_ids: string[];
    };
    if (row.split !== "test") continue;
    const vector = vectors.get(row.id);
    if (vector === undefined) continue;
    questions.push({
      id: row.id,
      vector,
      relevant: [...row.relevant_doc_ids],
    });
  }
  return questions;
}

/** The document vectors, from the shipped file. */
function loadDocuments(): { id: string; vector: number[] }[] {
  const payload = JSON.parse(readFileSync(EMBEDDINGS_FILE, "utf8")) as {
    records: { kind: string; id: string; vector: number[] }[];
  };
  return payload.records
    .filter((row) => row.kind === "documents")
    .map((row) => ({ id: row.id, vector: row.vector }));
}

// #region curve
const documents = loadDocuments();
const questions = loadTestQuestions();

console.log(
  `Held-out split: ${questions.length} questions, ${documents.length} documents, recall@${K}.`,
);
console.log("");
console.log("dims  recall@5  bytes   KiB");

for (const width of WIDTHS) {
  const queries: RankedQuery[] = questions.map((question) => {
    const query = question.vector.slice(0, width);
    const scored = documents.map((document) => ({
      id: document.id,
      score: cosineSimilarity(query, document.vector.slice(0, width)),
    }));
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    return {
      ranked: scored.slice(0, K).map((entry) => entry.id),
      relevant: question.relevant,
    };
  });
  const recall = recallAtK(queries, K);
  const bytes = documents.length * width * FLOAT32_BYTES;
  console.log(
    `${String(width).padStart(4)}  ${recall.toFixed(4)}  ${String(bytes).padStart(6)}  ${(bytes / 1024 + 1e-9).toFixed(1).padStart(6)}`,
  );
}
// #endregion curve
