/**
 * The shared retrieval layer, TypeScript side.
 *
 * Import it from a lab, an exercise or a project like this:
 *
 * ```ts
 * import { embed, cosineSimilarity, retrieve } from "../../shared/retrieval/index.ts";
 * ```
 *
 * `code/py/shared/retrieval/__init__.py` is the Python twin; the two agree
 * name for name and value for value.
 */

// The one HNSW implementation. Chapter 13's lab, exercise and example re-export
// these names; they must not write a second copy of the algorithm.
export {
  buildHnsw,
  HNSW_EF,
  HNSW_M,
  type HnswGraph,
  type HnswSearchTrace,
  type HnswStep,
  hnswNeighbours,
  hnswSearch,
  layerOf,
  searchHnsw,
} from "./hnsw.ts";
export {
  type AccessFilterOptions,
  type AnomalyScore,
  accessPredicate,
  anomalyScore,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  type Chunk,
  type ChunkOptions,
  type Corpus,
  type CorpusDocument,
  type CorpusQuestion,
  centroid,
  chunk,
  cosineSimilarity,
  DIMENSIONS,
  embed,
  embedBatch,
  hashVector,
  loadCorpus,
  type RerankedId,
  type RerankOptions,
  type RetrievalUser,
  type RetrieveOptions,
  rerank,
  retrieve,
  type ScoredId,
  searchIndex,
  tokenize,
  type VectorIndex,
} from "./retrieval.ts";
