/**
 * Lab 13 · vector databases.
 *
 * Three pieces:
 *
 * 1. `buildIndex` / `searchIndex` / `applyAccessFilter` — the exact vector
 *    index, the top-k search and the permission filter. These come straight
 *    from the shared retrieval layer (`../retrieval.ts`, R24) and are
 *    already wired up below: Chapter 13's job is not to reimplement them,
 *    it is to put a real database behind the same search.
 * 2. `pgvectorSchema` / `pgvectorQuery` — the SQL that creates the pgvector
 *    table and the SQL that searches it.
 * 3. `PGVectorStore` — the same search behind LangChain's `VectorStore`
 *    interface.
 *
 * YOUR TASK: implement the two SQL functions and the store (piece 2 and 3).
 * The signatures and the error types are fixed by the docstrings below and
 * by the checkpoint tests; the starter throws for them.
 *
 * ## The shared layer
 *
 * The retrieval layer lives in `../retrieval.ts`, which is the single
 * import site for this chapter. Do not write a second copy of the index,
 * the search or the access filter here — call the ones already imported
 * below.
 *
 * The Python twin lives in `code/py/labs/13/starter/index.py` and the two
 * agree name for name and value for value.
 */

import type { Document } from "@langchain/core/documents";
import { VectorStore } from "@langchain/core/vectorstores";
// Already the real, shared implementation (R24): not a stub, not a copy.
import {
  type AccessFilterOptions,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  DIMENSIONS,
  loadCorpus,
  type ScoredId,
  searchIndex,
  type VectorIndex,
} from "../retrieval.ts";

export {
  type AccessFilterOptions,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  DIMENSIONS,
  loadCorpus,
  type ScoredId,
  searchIndex,
  type VectorIndex,
};

/**
 * The SQL that creates the pgvector table.
 *
 * The statements, in order:
 *
 * 1. `CREATE EXTENSION IF NOT EXISTS vector;`
 * 2. A table `kestrel_ch13_documents` with:
 *    - `id text PRIMARY KEY`
 *    - `title text NOT NULL`
 *    - `body text NOT NULL`
 *    - `embedding vector(64) NOT NULL` (`DIMENSIONS` from the shared layer is 64)
 *    - `access_groups text[] NOT NULL`
 *    - `tenant_id text NOT NULL`
 * 3. An HNSW index over `embedding`, using the cosine operator class:
 *    `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops);`
 *
 * The SQL is returned as one string, with the statements separated by
 * semicolons and a newline. It is a constant: the lab never interpolates a
 * value into it.
 */
export function pgvectorSchema(): string {
  throw new Error("Implement pgvectorSchema");
}

/**
 * The SQL that searches the pgvector table.
 *
 * The query is:
 *
 * ```sql
 * SELECT id, title, body, 1 - (embedding <=> $1::vector) AS score
 * FROM kestrel_ch13_documents
 * WHERE tenant_id = $3::text AND access_groups && $2::text[]
 * ORDER BY embedding <=> $1::vector
 * LIMIT $4;
 * ```
 *
 * The `<=>` operator is pgvector's cosine **distance**. The score is
 * `1 - distance`, so it is the cosine **similarity**: higher is nearer, and
 * it is the same number the in-process search computes. `title` and `body`
 * travel with the row so the LangChain store can build a `Document` without
 * a second query.
 *
 * The tenant check is required: a group-only predicate leaks documents from
 * other tenants that share the reader's groups. The four parameters are the
 * query vector, the reader's access groups, the reader's tenant and the
 * number of results. The SQL is returned as a constant with `$1` to `$4` as
 * placeholders; the values are passed separately, so nothing is ever
 * interpolated into the string.
 */
export function pgvectorQuery(): string {
  throw new Error("Implement pgvectorQuery");
}

/**
 * The runner that executes the SQL.
 *
 * It is a function, not a connection, so the store never opens a socket and
 * the tests can run it against a recording.
 */
export type PgRunner = (
  sql: string,
  params: (string | number | string[])[],
) => Promise<Record<string, unknown>[]>;

/** One document the store returns. */
export type PGDocument = {
  id: string;
  text: string;
  score: number;
};

/** The options the store is built with. */
export type PGVectorStoreOptions = {
  run: PgRunner;
  embed: (text: string) => number[];
  groups?: string[];
  /** The reader's tenant. Required: a group-only check leaks across tenants. */
  tenantId: string;
};

/**
 * A LangChain-compatible vector store over pgvector.
 *
 * `PGVectorStore` extends LangChain's `VectorStore` base class, so it can be
 * handed to a retriever or to a chain. It holds a connection runner — a
 * function that takes SQL and its parameters and returns the rows — so the
 * store itself never opens a socket and the tests can run it against a
 * recording.
 *
 * The base class gives `similaritySearch` and `similaritySearchWithScore`: they
 * embed the text with the embeddings you pass to `super`, then call
 * `similaritySearchVectorWithScore`, which is yours.
 *
 * The Python twin uses `langchain_core.vectorstores.VectorStore`.
 */
export class PGVectorStore extends VectorStore {
  constructor(_options: PGVectorStoreOptions) {
    // TypeScript requires a `super` call in a derived constructor even when
    // it never returns; the throw right after is what the reader has to
    // replace.
    super({ embedDocuments: async () => [], embedQuery: async () => [] }, {});
    throw new Error("Implement PGVectorStore");
  }

  _vectorstoreType(): string {
    throw new Error("Implement PGVectorStore._vectorstoreType");
  }

  async similaritySearchVectorWithScore(
    _query: number[],
    _k: number,
  ): Promise<[Document, number][]> {
    throw new Error("Implement PGVectorStore.similaritySearchVectorWithScore");
  }

  async addVectors(): Promise<string[]> {
    throw new Error("PGVectorStore is read-only in this lab");
  }

  async addDocuments(): Promise<string[]> {
    throw new Error("PGVectorStore is read-only in this lab");
  }
}
