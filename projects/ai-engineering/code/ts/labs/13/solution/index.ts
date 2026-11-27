/**
 * Lab 13 · vector databases — the solution.
 *
 * Three pieces:
 *
 * 1. `buildIndex` / `searchIndex` / `applyAccessFilter` — the exact vector
 *    index, the top-k search and the permission filter over the shipped
 *    Kestrel corpus. These are the shared layer's own functions, re-exported:
 *    see `../retrieval.ts`.
 * 2. `pgvectorSchema` / `pgvectorQuery` — the SQL that creates the pgvector
 *    table and the SQL that searches it.
 * 3. `PGVectorStore` — the same search behind LangChain's `VectorStore`
 *    interface.
 *
 * The retrieval layer comes from `../retrieval.ts`, which is the single
 * import site for the shared layer (R24). Nothing here reimplements the
 * index, the search or the filter.
 */

import { Document } from "@langchain/core/documents";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { VectorStore } from "@langchain/core/vectorstores";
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
 * 2. `SET search_path TO public, kestrel_seed;` — `make seed` installs the
 *    vector extension in `kestrel_seed`, so the type needs that schema on the
 *    path; before seeding, `CREATE EXTENSION` puts it in `public` instead.
 * 3. A table `kestrel_ch13_documents` with:
 *    - `id text PRIMARY KEY`
 *    - `title text NOT NULL`
 *    - `body text NOT NULL`
 *    - `embedding vector(64) NOT NULL`
 *    - `access_groups text[] NOT NULL`
 *    - `tenant_id text NOT NULL` — part of the permission rule
 * 4. An HNSW index over `embedding`, using the cosine operator class:
 *    `CREATE INDEX ... USING hnsw (embedding vector_cosine_ops);`
 *
 * The embedding is 64-dimensional because that is the dimension the shared
 * retrieval layer's corpus ships (`DIMENSIONS`); the table and the
 * in-process index must agree on it or a row insert fails.
 *
 * The SQL is returned as one string, with the statements separated by
 * semicolons and a newline. It is a constant: the lab never interpolates a
 * value into it.
 */
export function pgvectorSchema(): string {
  return [
    "CREATE EXTENSION IF NOT EXISTS vector;",
    "SET search_path TO public, kestrel_seed;",
    "CREATE TABLE IF NOT EXISTS kestrel_ch13_documents (",
    "  id text PRIMARY KEY,",
    "  title text NOT NULL,",
    "  body text NOT NULL,",
    `  embedding vector(${DIMENSIONS}) NOT NULL,`,
    "  access_groups text[] NOT NULL,",
    "  tenant_id text NOT NULL",
    ");",
    "CREATE INDEX IF NOT EXISTS kestrel_ch13_documents_embedding_hnsw",
    "  ON kestrel_ch13_documents USING hnsw (embedding vector_cosine_ops);",
  ].join("\n");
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
 * The tenant check is **not optional**. A group-only predicate lets a reader
 * in one tenant see documents with the same groups in another tenant; the
 * Kestrel rule is tenant **and** group, on both sides of the comparison. The
 * four parameters are the query vector, the reader's access groups, the
 * reader's tenant and the number of results. The SQL is returned as a
 * constant with `$1` to `$4` as placeholders; the values are passed
 * separately, so nothing is ever interpolated into the string.
 */
export function pgvectorQuery(): string {
  return [
    "SELECT id, title, body, 1 - (embedding <=> $1::vector) AS score",
    "FROM kestrel_ch13_documents",
    "WHERE tenant_id = $3::text AND access_groups && $2::text[]",
    "ORDER BY embedding <=> $1::vector",
    "LIMIT $4;",
  ].join("\n");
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
 * handed to a retriever or to a chain.
 */
export class PGVectorStore extends VectorStore {
  private run: PgRunner;
  private embedText: (text: string) => number[];
  private groups: string[];
  private tenantId: string;

  constructor(options: PGVectorStoreOptions) {
    // The base class wants an `EmbeddingsInterface`; this lab's embedding is
    // a synchronous lookup, so it is wrapped just enough to satisfy the
    // interface without pretending it is an async model call.
    const embeddings: EmbeddingsInterface = {
      embedDocuments: async (texts: string[]) =>
        texts.map((text) => options.embed(text)),
      embedQuery: async (text: string) => options.embed(text),
    };
    super(embeddings, {});
    if (
      typeof options.tenantId !== "string" ||
      options.tenantId.trim().length === 0
    ) {
      // Deny by construction. Without a tenant the SQL would match rows in
      // every tenant that shares the reader's groups.
      throw new RangeError("PGVectorStore needs the reader's tenantId");
    }
    this.run = options.run;
    this.embedText = options.embed;
    this.groups = options.groups ?? [];
    this.tenantId = options.tenantId;
  }

  _vectorstoreType(): string {
    return "pgvector-kestrel-ch13";
  }

  async similaritySearchVectorWithScore(
    query: number[],
    k: number,
  ): Promise<[Document, number][]> {
    const rows = await this.run(pgvectorQuery(), [
      `[${query.map((value) => String(value)).join(",")}]`,
      this.groups,
      this.tenantId,
      k,
    ]);
    return rows.map((row) => [
      new Document({
        id: String(row.id ?? ""),
        pageContent: String(row.body ?? ""),
        metadata: { title: String(row.title ?? ""), id: String(row.id ?? "") },
      }),
      Number(row.score ?? 0),
    ]);
  }

  async similaritySearchWithScore(
    query: string,
    k = 4,
  ): Promise<[Document, number][]> {
    return this.similaritySearchVectorWithScore(this.embedText(query), k);
  }

  async similaritySearch(query: string, k = 4): Promise<Document[]> {
    const results = await this.similaritySearchWithScore(query, k);
    return results.map(([document]) => document);
  }

  async addVectors(): Promise<string[]> {
    throw new Error("PGVectorStore is read-only in this lab");
  }

  async addDocuments(): Promise<string[]> {
    throw new Error("PGVectorStore is read-only in this lab");
  }

  static async fromTexts(): Promise<PGVectorStore> {
    throw new Error("PGVectorStore is read-only in this lab");
  }

  static async fromDocuments(): Promise<PGVectorStore> {
    throw new Error("PGVectorStore is read-only in this lab");
  }
}
