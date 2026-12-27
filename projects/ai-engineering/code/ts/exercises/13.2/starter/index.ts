/**
 * Exercise 13.2: build HNSW's layer structure in memory — the starter.
 *
 * Chapter 12 embedded the corpus. Chapter 13 searches it, and this exercise
 * is the heart of that: you write the **graph** that a vector database writes
 * for you, and you show that it returns the same neighbours as the exact,
 * brute-force search.
 *
 * YOUR CHANGE: implement `buildHnsw`, `hnswSearch`, `searchHnsw`,
 * `hnswNeighbours` and `layerOf`.
 *
 * ## The mental model
 *
 * An HNSW index is a **stack of layers of graphs**. Every document is in
 * layer 0. A few documents are also in layer 1, fewer again in layer 2, and
 * so on. Each layer is a sparse graph whose edges join documents that are
 * close together in vector space.
 *
 * A search walks the stack **from the top down**:
 *
 * 1. On the top layer, walk greedily to the node closest to the query.
 * 2. Drop to the layer below and walk greedily again, starting from where
 *    you stopped. Use the better of the two as the starting point.
 * 3. Repeat until you reach layer 0.
 * 4. On layer 0, collect the `k` best candidates.
 *
 * The upper layers are sparse and long-range: they get you roughly to the
 * right part of the space quickly. The bottom layer is dense and short-range:
 * it gets you exactly there. You never scan the whole corpus.
 *
 * ## The contract
 *
 * `buildHnsw(vectors, ids)` returns the graph:
 *
 * - `levels`: how many layers the stack has (at least 1).
 * - `ids`: the document ids, in the order they were given.
 * - `vectors`: the vectors, in the same order.
 * - `levelsOf`: the id of each document, its **top** layer. Layer 0 is the
 *   bottom layer, so the top layer is the largest number.
 * - `neighbours`: for each id, for each layer it belongs to, the ids it is
 *   linked to on that layer. A document that belongs to layers 0 and 1 has
 *   `neighbours[id][0]` and `neighbours[id][1]`, and **no** `neighbours[id][2]`.
 *
 * `layerOf(graph, id)` gives a document's top layer.
 *
 * `searchHnsw(graph, query, k)` searches and reports what it did:
 *
 * - `hits`: the `k` nearest documents, best first, each with its `id` and
 *   its `score`.
 * - `steps`: what happened, one entry per layer visited, **from the top layer
 *   down**. Each step has:
 *   - `layer`: the layer it happened on;
 *   - `entry`: the document the walk started from on that layer;
 *   - `visited`: every document the walk looked at on that layer;
 *   - `best`: the document the walk finished on.
 *
 * `hnswSearch(graph, query, k)` is `searchHnsw(...).hits`, and nothing else.
 *
 * `hnswNeighbours(graph, id)` gives the ids one document is linked to, on
 * its own top layer.
 *
 * ## The rules
 *
 * 1. Every document is in layer 0, and every document has at least one
 *    neighbour on its own top layer.
 * 2. A document is only on layers 0 to its own: it is never on a layer above
 *    its top layer.
 * 3. An edge only ever joins two documents that are **close** — the closer
 *    two documents are, the more likely they are to be linked — and that
 *    are on the **same layer**: a neighbour listed on layer L is itself on
 *    layer L.
 * 4. The walk is **greedy**: on a layer, keep moving to the neighbour that
 *    is closer to the query, and stop when no neighbour is closer.
 * 5. The search visits the layers from the **top down**, and the `steps`
 *    come back in that order.
 * 6. On the shipped 40-document corpus the result is the same as the exact
 *    search: the same ids in the same order, and the same scores. On 500
 *    points, many more than the search width, the search looks at fewer
 *    than half of them and still finds at least 9 in 10 of the true nearest
 *    neighbours: that is the whole point of the graph.
 * 7. A `k` below 1 is refused: TypeScript rejects with a `RangeError`,
 *    Python raises `ValueError`.
 * 8. The same vectors always give the same graph and the same answer.
 *
 * ## Use the shared layer
 *
 * The similarity comes from the shared retrieval layer
 * (`shared/retrieval`): use `cosineSimilarity` for every comparison, and
 * `buildCorpusIndex` for the shipped corpus. Do not write your own cosine
 * similarity — Chapter 12 embeds, Chapter 13 searches, and both must give
 * the same number for the same pair or a reader moving between them would
 * meet two different answers.
 *
 * The TypeScript twin lives in `code/ts/exercises/13.2/starter/index.ts` and
 * the two agree name for name and value for value.
 */

import type { ScoredId } from "../../../shared/retrieval/index.ts";
import { cosineSimilarity } from "../../../shared/retrieval/index.ts";

export type { ScoredId };
export { cosineSimilarity };

/** One step of the walk: what happened on one layer. */
export type HnswStep = {
  /** The layer the walk happened on. */
  layer: number;
  /** The document the walk started from on that layer. */
  entry: string;
  /** Every document the walk looked at on that layer. */
  visited: string[];
  /** The document the walk finished on. */
  best: string;
};

/** The graph `buildHnsw` returns. */
export type HnswGraph = {
  /** How many layers the stack has. */
  levels: number;
  /** The document ids, in the order they were given. */
  ids: string[];
  /** The vectors, in the same order. */
  vectors: number[][];
  /** The top layer of each document, keyed by id. */
  levelsOf: Record<string, number>;
  /** The neighbours of each document, by layer. */
  neighbours: Record<string, Record<string, string[]>>;
};

/** What `searchHnsw` returns: the hits and the trace. */
export type HnswSearchTrace = {
  /** The `k` nearest documents, best first. */
  hits: ScoredId[];
  /** What happened on each layer, from the top layer down. */
  steps: HnswStep[];
};

/** How many neighbours a document keeps on a layer. */
export const HNSW_M = 8;

/** How many candidates the walk keeps while it is descending. */
export const HNSW_EF = 64;

/**
 * Build the HNSW graph over the given vectors.
 *
 * The documents are spread over the layers by a deterministic rule, so the
 * same vectors always give the same graph.
 */
export function buildHnsw(_vectors: number[][], _ids: string[]): HnswGraph {
  throw new Error("not implemented yet");
}

/**
 * Search the HNSW graph for the `k` nearest documents, and report the walk.
 */
export function searchHnsw(
  _graph: HnswGraph,
  _query: number[],
  _k: number,
): HnswSearchTrace {
  throw new Error("not implemented yet");
}

/**
 * Search the HNSW graph for the `k` nearest documents, best first.
 */
export function hnswSearch(
  _graph: HnswGraph,
  _query: number[],
  _k: number,
): ScoredId[] {
  throw new Error("not implemented yet");
}

/**
 * The ids one document is linked to, on its own top layer.
 */
export function hnswNeighbours(_graph: HnswGraph, _id: string): string[] {
  throw new Error("not implemented yet");
}

/**
 * The top layer of one document.
 */
export function layerOf(_graph: HnswGraph, _id: string): number {
  throw new Error("not implemented yet");
}
