/**
 * EXAMPLE: searching a vector index, with and without pgvector.
 *
 * Everything printed here is produced by the book's **shared retrieval
 * layer** — `code/ts/shared/retrieval/` — and by the shared metrics module.
 * The corpus is the Kestrel one the book ships: 40 documents and 100
 * labelled questions, with their vectors precomputed. Nothing is embedded
 * at run time and nothing calls a network.
 *
 * Run it:
 *
 *   pnpm exec tsx examples/13/search.ts
 *
 * The Python twin is `code/py/examples/13/search.py`; the two print the same
 * lines, so the recording in `search.txt` holds for both.
 */

import { meanReciprocalRank, recallAtK } from "../../shared/metrics/index.ts";
import {
  buildCorpusIndex,
  embed,
  loadCorpus,
  searchIndex,
} from "../../shared/retrieval/index.ts";

/**
 * The SQL that creates the pgvector table.
 *
 * It is the schema the lab's `pgvectorSchema()` returns, written out here
 * because the chapter shows it. The 64 dimensions are the corpus's own:
 * `DIMENSIONS` in the shared layer.
 */
const SCHEMA = [
  "CREATE EXTENSION IF NOT EXISTS vector;",
  "CREATE TABLE IF NOT EXISTS kestrel_ch13_documents (",
  "  id text PRIMARY KEY,",
  "  title text NOT NULL,",
  "  body text NOT NULL,",
  "  embedding vector(64) NOT NULL,",
  "  access_groups text[] NOT NULL,",
  "  tenant_id text NOT NULL",
  ");",
  "CREATE INDEX IF NOT EXISTS kestrel_ch13_documents_embedding_hnsw",
  "  ON kestrel_ch13_documents USING hnsw (embedding vector_cosine_ops);",
].join("\n");

/**
 * The SQL that searches it.
 *
 * `<=>` is pgvector's cosine **distance**, so the score is `1 - distance`:
 * the cosine **similarity**, the same number the in-process search computes.
 * The tenant is checked as well as the groups: a group-only predicate would
 * match rows belonging to other tenants.
 */
const QUERY = [
  "SELECT id, title, body, 1 - (embedding <=> $1::vector) AS score",
  "FROM kestrel_ch13_documents",
  "WHERE tenant_id = $3::text AND access_groups && $2::text[]",
  "ORDER BY embedding <=> $1::vector",
  "LIMIT $4;",
].join("\n");

/** The question the example searches for. */
const QUESTION = "How long is a Kestrel export download link valid?";

/** The reader's access groups, and the tenant the reader is in. */
const GROUPS = ["engineering", "support"];
const TENANT = "kestrel-platform";

// #region search
const corpus = loadCorpus();
const index = buildCorpusIndex();

console.log(
  "EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.",
);
console.log(
  "shared/retrieval holds the embedding, the similarity and the index.",
);
console.log("");
console.log(`Documents in the corpus: ${corpus.documents.length}`);
console.log(`Questions in the corpus: ${corpus.questions.length}`);
console.log("");

// The embedding is a lookup over the corpus's own precomputed vectors. No
// model runs here.
const query = embed(QUESTION);
console.log(`Query: ${QUESTION}`);
console.log(
  `Embedding: a lookup over ${corpus.documents.length} precomputed vectors`,
);
console.log("");

console.log("The exact search, over every document:");
const all = searchIndex(index, query, 3);
for (const [position, hit] of all.entries()) {
  console.log(`  ${position + 1}. ${hit.id}  score ${hit.score.toFixed(4)}`);
}
console.log("");

console.log(
  `Documents kept for the reader in ${TENANT} with ${GROUPS.join(", ")}:`,
);
const kept = searchIndex(index, query, 40, (entry) => {
  // The filter runs before the ranking is built: a document the reader may
  // not read is never scored, never ranked and never returned.
  // A document with no tenant belongs to nobody, so it is not kept either.
  if (entry.tenantId !== TENANT) return false;
  return (entry.accessGroups ?? []).some((group) => GROUPS.includes(group));
});
console.log(`  ${kept.length} of ${index.ids.length} documents`);
for (const [position, hit] of kept.slice(0, 3).entries()) {
  console.log(`  ${position + 1}. ${hit.id}  score ${hit.score.toFixed(4)}`);
}
console.log("");

// The metrics come from the shared metrics module, over the held-out split.
const testSplit = corpus.questions.filter(
  (question) => question.split === "test",
);
const ranked = testSplit.map((question) => ({
  ranked: searchIndex(index, question.vector, 5).map((hit) => hit.id),
  relevant: question.relevantDocIds,
}));
console.log(
  `Measured on the held-out test split (${ranked.length} questions):`,
);
console.log(`  recall@5  ${recallAtK(ranked, 5).toFixed(4)}`);
console.log(`  MRR       ${meanReciprocalRank(ranked).toFixed(4)}`);
console.log("");

console.log("The same search in SQL, with pgvector:");
console.log(SCHEMA);
console.log("");
console.log(QUERY);
// #endregion search
