/**
 * The solution: the book's shared retrieval layer, used as it is.
 *
 * There is no private copy here. `code/ts/shared/retrieval/` holds the one
 * implementation Chapter 12, Chapter 13, Chapter 14, Chapter 15 and Project C
 * all use, and its Python twin lives at `code/py/shared/retrieval/`. This file
 * only re-exports it, so the lab's call sites read the same in both languages
 * and the page can quote one recall@k.
 */
export {
  type AccessFilterOptions,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  type Chunk,
  type ChunkOptions,
  type Corpus,
  type CorpusDocument,
  type CorpusQuestion,
  chunk,
  cosineSimilarity,
  DIMENSIONS,
  embed,
  embedBatch,
  hashVector,
  loadCorpus,
  type RerankedId,
  type RerankOptions,
  type RetrieveOptions,
  rerank,
  retrieve,
  type ScoredId,
  searchIndex,
  tokenize,
  type VectorIndex,
} from "../../../shared/retrieval/index.ts";
