/**
 * YOUR CHANGE: the retrieval the lab uses.
 *
 * The book's shared retrieval layer already does this, in both languages:
 *
 *   TypeScript: import { chunk, embed, retrieve } from "../../../shared/retrieval/index.ts";
 *   Python:     from shared.retrieval import chunk, embed, retrieve
 *
 * Use it. Do not write a private copy: Chapter 12, Chapter 13, Chapter 15 and
 * Project C all use the same module, and a second chunker or a second
 * retrieval would put two different rankings in the book.
 *
 * While you work, the functions below are the ones the lab calls. Replace their
 * bodies with calls into the shared layer.
 */

/** One chunk of a document. */
export type Chunk = {
  /** The chunk's index within the document, counting from 0. */
  index: number;
  /** The chunk's text. */
  text: string;
  /** The character offset in the original text where the chunk starts. */
  start: number;
  /** The character offset in the original text where the chunk ends. */
  end: number;
  /** The chunk's id: the document id and the chunk index. */
  id: string;
};

/** How to chunk a document. */
export type ChunkOptions = {
  /** The chunking strategy: "fixed", "sentence" or "paragraph". */
  strategy?: "fixed" | "sentence" | "paragraph";
  /** The chunk size in characters. */
  chunkSize?: number;
  /** How many characters two neighbouring chunks share. */
  overlap?: number;
  /** The id the chunks are numbered under. */
  documentId?: string;
};

/** One retrieved document, with its score. */
export type ScoredId = {
  /** The id of the document or chunk that was retrieved. */
  id: string;
  /** The similarity score, higher means closer. */
  score: number;
  /** The tenant that owns the document, when known. */
  tenantId?: string;
  /** The access groups that may read the document, when known. */
  accessGroups?: string[];
};

/** The index the retrieval searches. */
export type VectorIndex = {
  /** The ids, in the order they were given. */
  ids: string[];
  /** The vectors, in the same order. */
  vectors: number[][];
  /** The tenant that owns each entry, when known. */
  tenants?: (string | undefined)[];
  /** The access groups that may read each entry, when known. */
  accessGroups?: (string[] | undefined)[];
};

/**
 * Split a text into chunks.
 *
 * The shared chunker is the one that does this: it cuts a sliding window of
 * `chunkSize` characters that advances by `chunkSize - overlap`, so two
 * neighbouring chunks share `overlap` characters and a sentence that straddles
 * a boundary is still whole in at least one of them.
 */
export function chunk(_text: string, _options: ChunkOptions = {}): Chunk[] {
  throw new Error(
    "not implemented yet: use the shared retrieval layer (shared/retrieval)",
  );
}

/** The vector the shared corpus holds for a text. */
export function embed(_text: string): number[] {
  throw new Error(
    "not implemented yet: use the shared retrieval layer (shared/retrieval)",
  );
}

/** The top-k documents for a query vector. */
export function retrieve(
  _query: readonly number[],
  _index: VectorIndex,
  _options: { k?: number } = {},
): ScoredId[] {
  throw new Error(
    "not implemented yet: use the shared retrieval layer (shared/retrieval)",
  );
}

/** Build an index over the shipped corpus. */
export function buildCorpusIndex(): VectorIndex {
  throw new Error(
    "not implemented yet: use the shared retrieval layer (shared/retrieval)",
  );
}
