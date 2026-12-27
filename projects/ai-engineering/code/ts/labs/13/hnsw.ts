/**
 * Chapter 13's approximate index: HNSW, the Hierarchical Navigable Small
 * World graph.
 *
 * A vector database does not scan every row to answer a query: it keeps an
 * index that follows a few links instead. HNSW is a stack of layers of
 * graphs. Every document is in layer 0; a few are also in layer 1, fewer in
 * layer 2, and the sparse top layer gets the walk to roughly the right place
 * before the dense floor finishes it.
 *
 * The algorithm lives in **one** place — `shared/retrieval/hnsw.ts` — and is
 * re-exported here so this lab, exercise 13.2, the chapter's step-through and
 * Python all use the same graph and the same trace. The similarity comes
 * from the shared retrieval layer, so the scores are the numbers Chapters 12
 * and 14 quote.
 *
 * Two honest details about this particular implementation: layers are
 * assigned by a deterministic positional rule (not the paper's random
 * exponential rule), and the bottom-layer beam is `HNSW_EF = 64`. On the
 * shipped 40-document corpus the beam is wider than the corpus, so the floor
 * looks at everything; the second half of `examples/13/hnsw.ts` runs the same
 * graph on 500 points, where it does not. It is a teaching graph, not a
 * latency result.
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
} from "../../shared/retrieval/index.ts";
