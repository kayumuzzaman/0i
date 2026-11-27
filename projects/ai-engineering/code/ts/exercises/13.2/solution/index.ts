/**
 * Exercise 13.2: build HNSW's layer structure in memory — the solution.
 *
 * The index is a stack of layers of graphs. Every document is in layer 0; a
 * few are also in layer 1, fewer again in layer 2. A search walks the stack
 * from the top down, greedy on each sparse layer, and finishes with a beam
 * search on the dense floor.
 *
 * There is one HNSW in the book, in `shared/retrieval/hnsw.ts`. It is
 * re-exported here so the exercise's call sites and the lab's call sites are
 * identical and cannot disagree about a neighbour. This file teaches the
 * shape by using it, not by copying the algorithm into a second module.
 */

export {
  buildHnsw,
  cosineSimilarity,
  HNSW_EF,
  HNSW_M,
  type HnswGraph,
  type HnswSearchTrace,
  type HnswStep,
  hnswNeighbours,
  hnswSearch,
  layerOf,
  type ScoredId,
  searchHnsw,
} from "../../../shared/retrieval/index.ts";
