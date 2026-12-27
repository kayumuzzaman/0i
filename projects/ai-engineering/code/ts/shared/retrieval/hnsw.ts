/**
 * The one HNSW implementation in the book, shared by every chapter, lab and
 * exercise that needs an approximate index.
 *
 * HNSW — the Hierarchical Navigable Small World graph — is a stack of layers
 * of graphs. Every document is in layer 0; a few are also in layer 1, fewer
 * again in layer 2. On each layer a document links to its nearest neighbours,
 * so the links are short. A search walks the stack from the top down: greedy
 * hops on the sparse upper layers get it to the right part of the space, and a
 * beam search on the dense bottom layer gets it to the right documents.
 *
 * This is the shared implementation (the house rule R24: one copy of each
 * algorithm, in `code/{ts,py}/shared/retrieval/`). The similarity comes from
 * {@link cosineSimilarity} in the same layer, so the graph and the search use
 * exactly the same scores as the exact search. Teaching files may re-export
 * these functions under chapter-local names; they must not rewrite them.
 *
 * ## What this is and is not
 *
 * It is a **deterministic, offline teaching index**, not a production vector
 * database. Layer assignment depends only on a document's position, and the
 * greedy walk starts at the nearest top-layer document rather than sampling an
 * entry point; that makes the trace reproducible across both language tracks
 * and across runs. The bottom layer searches with a beam of width `ef`
 * (`HNSW_EF` by default), which is the speed-versus-recall knob. Every link
 * joins two documents on the same layer.
 *
 * The Python twin is `code/py/shared/retrieval/hnsw.py`; the two agree name
 * for name, argument for argument and value for value.
 */

import { cosineSimilarity, type ScoredId } from "./retrieval.ts";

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

/** The graph {@link buildHnsw} returns. */
export type HnswGraph = {
  /** How many layers the stack has. */
  levels: number;
  /** The document ids, in the order they were given. */
  ids: string[];
  /** The vectors, in the same order. */
  vectors: number[][];
  /** The top layer of each document, keyed by id. */
  levelsOf: Record<string, number>;
  /** The neighbours of each document, by layer (the layer key is a string). */
  neighbours: Record<string, Record<string, string[]>>;
};

/** What {@link searchHnsw} returns: the hits and the trace. */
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
 * The layer of a document comes from a deterministic rule that depends only
 * on its position and the size of the corpus, so the same vectors always give
 * the same graph. On every layer a document is linked to the `HNSW_M`
 * documents nearest to it on that layer, which keeps the edges short.
 *
 * The nearest neighbours always come from the members of the same layer: the
 * bottom layer holds the whole corpus, and an upper layer holds only its own
 * members, so no link ever crosses from one layer to another. The number of
 * layers is chosen so that the top layer holds at least two documents, which
 * gives the walk somewhere to go from the first layer on.
 *
 * **Edge cases.** An empty pair of lists gives a one-level empty graph;
 * mismatched lengths and non-string ids are refused.
 */
export function buildHnsw(vectors: number[][], ids: string[]): HnswGraph {
  if (!Array.isArray(vectors) || !Array.isArray(ids)) {
    throw new TypeError(
      "buildHnsw takes an array of vectors and an array of ids",
    );
  }
  if (vectors.length !== ids.length) {
    throw new RangeError("buildHnsw needs one id per vector");
  }
  for (const id of ids) {
    if (typeof id !== "string") throw new TypeError("ids must be strings");
  }
  if (ids.length === 0) {
    return {
      levels: 1,
      ids: [],
      vectors: [],
      levelsOf: {},
      neighbours: {},
    };
  }

  const levelsOf: Record<string, number> = {};
  const neighbours: Record<string, Record<string, string[]>> = {};
  const position = positionsOf(ids);

  // One layer per doubling of the corpus. Layer L holds every 2**L-th
  // document, so the top layer, the largest L with 2**L < n, holds at least
  // two documents and the bottom holds all of them.
  const levels = ids.length < 3 ? 1 : Math.floor(Math.log2(ids.length - 1)) + 1;
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    if (id === undefined) continue;
    levelsOf[id] = layerFor(index, levels);
    neighbours[id] = {};
  }

  for (let layer = 0; layer < levels; layer += 1) {
    const members = ids.filter((id) => (levelsOf[id] ?? 0) >= layer);
    for (const id of members) {
      // Links stay inside the layer: a neighbour on layer L is itself on
      // layer L.
      const sameLayer = members.filter((other) => other !== id);
      const links = neighbours[id];
      if (links === undefined) continue;
      links[String(layer)] = nearestWithin(
        id,
        sameLayer,
        vectors,
        position,
        HNSW_M,
      );
    }
  }

  return {
    levels,
    ids: [...ids],
    vectors: vectors.map((vector) => [...vector]),
    levelsOf,
    neighbours,
  };
}

/** The top layer of one document. */
export function layerOf(graph: HnswGraph, id: string): number {
  const level = graph.levelsOf[id];
  if (level === undefined) throw new RangeError(`${id} is not in the graph`);
  return level;
}

/** The ids one document is linked to, on its own top layer. */
export function hnswNeighbours(graph: HnswGraph, id: string): string[] {
  const level = layerOf(graph, id);
  return [...(graph.neighbours[id]?.[String(level)] ?? [])];
}

/**
 * Search the HNSW graph for the `k` nearest documents, and report the walk.
 *
 * Every layer but the bottom is a greedy walk: move to the closer neighbour
 * and stop when no neighbour is closer. The layers are visited top down and
 * the node the walk finishes on is where the next layer starts. The bottom
 * layer is a beam of width `ef` (`HNSW_EF` unless you pass another, and never
 * narrower than `k`); it keeps going while the best candidate can still beat
 * the worst result.
 *
 * **Edge cases.** An empty graph returns no hits and no steps. `k` or `ef`
 * below 1 is refused. Hits are ordered by descending score, with the index's own order
 * as the tie-break — the same rule the exact search uses.
 */
export function searchHnsw(
  graph: HnswGraph,
  query: number[],
  k: number,
  ef: number = HNSW_EF,
): HnswSearchTrace {
  if (graph === null || typeof graph !== "object") {
    throw new TypeError("searchHnsw takes an HNSW graph");
  }
  if (!Array.isArray(query)) {
    throw new TypeError("the query must be an array of numbers");
  }
  if (typeof k !== "number" || !Number.isFinite(k) || k < 1) {
    throw new RangeError("k must be a number of at least 1");
  }
  if (typeof ef !== "number" || !Number.isInteger(ef) || ef < 1) {
    throw new RangeError("ef must be a number of at least 1");
  }
  if (graph.ids.length === 0) return { hits: [], steps: [] };

  const position = positionsOf(graph.ids);
  const vectors = graph.vectors;
  const scoreOf = (id: string): number => {
    const index = position.get(id);
    const vector = index === undefined ? undefined : vectors[index];
    return vector === undefined ? 0 : cosineSimilarity(query, vector);
  };
  // The tie-break is the index's own order. Without it the HNSW search and
  // the exact search would disagree about a tie in the same corpus.
  const byScore = (a: ScoredId, b: ScoredId): number => {
    if (b.score !== a.score) return b.score - a.score;
    return (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0);
  };

  const steps: HnswStep[] = [];

  // The top layer is small, so its entry point is looked up directly. That
  // makes the walk reproducible: the same query always starts in the same
  // place.
  const top = graph.ids.filter(
    (id) => (graph.levelsOf[id] ?? 0) === graph.levels - 1,
  );
  let current: string | undefined = top.reduce<ScoredId | undefined>(
    (best, id) => {
      const candidate = { id, score: scoreOf(id) };
      return best === undefined || byScore(candidate, best) < 0
        ? candidate
        : best;
    },
    undefined,
  )?.id;
  if (current === undefined) return { hits: [], steps };

  for (let layer = graph.levels - 1; layer >= 0; layer -= 1) {
    const entry: string = current;
    const visited: string[] = [];
    let best: string = entry;
    let bestScore = scoreOf(entry);

    if (layer > 0) {
      visited.push(entry);
      for (;;) {
        const candidates = graph.neighbours[best]?.[String(layer)] ?? [];
        let moved = false;
        for (const candidate of candidates) {
          if (visited.includes(candidate)) continue;
          visited.push(candidate);
          const score = scoreOf(candidate);
          const candidateRank = position.get(candidate) ?? 0;
          const bestRank = position.get(best) ?? 0;
          if (
            score > bestScore ||
            (score === bestScore && candidateRank < bestRank)
          ) {
            bestScore = score;
            best = candidate;
            moved = true;
          }
        }
        if (!moved) break;
      }
      steps.push({ layer, entry, visited, best });
      current = best;
      continue;
    }

    // The bottom layer: a beam of width max(ef, k).
    const width = Math.max(ef, k);
    const candidates: ScoredId[] = [];
    const results: ScoredId[] = [];
    const seen = new Set<string>();
    const push = (id: string): void => {
      if (seen.has(id)) return;
      seen.add(id);
      visited.push(id);
      const scored = { id, score: scoreOf(id) };
      candidates.push(scored);
      candidates.sort(byScore);
      results.push(scored);
      results.sort(byScore);
      if (candidates.length > width) candidates.length = width;
      if (results.length > width) results.length = width;
    };
    // The beam records every document it looks at, the entry point included.
    push(entry);

    while (candidates.length > 0) {
      const candidate = candidates[0];
      const worst = results[results.length - 1];
      if (candidate === undefined) break;
      if (
        results.length >= width &&
        worst !== undefined &&
        byScore(candidate, worst) >= 0
      ) {
        break;
      }
      candidates.shift();
      const links = graph.neighbours[candidate.id]?.[String(layer)] ?? [];
      for (const neighbour of links) push(neighbour);
    }

    const finalBest = results[0]?.id ?? entry;
    steps.push({ layer, entry, visited, best: finalBest });
    current = finalBest;

    return {
      hits: [...results].sort(byScore).slice(0, k),
      steps,
    };
  }

  return { hits: [], steps };
}

/** Search the HNSW graph for the `k` nearest documents, best first. */
export function hnswSearch(
  graph: HnswGraph,
  query: number[],
  k: number,
  ef: number = HNSW_EF,
): ScoredId[] {
  return searchHnsw(graph, query, k, ef).hits;
}

/** The layer of the document at `position`. */
function layerFor(position: number, levels: number): number {
  let level = 0;
  let remaining = position;
  while (level < levels - 1 && remaining % 2 === 0) {
    remaining /= 2;
    level += 1;
  }
  return level;
}

/** The id-to-position map, built once so lookups never scan the id list. */
function positionsOf(ids: readonly string[]): Map<string, number> {
  const position = new Map<string, number>();
  ids.forEach((id, index) => {
    position.set(id, index);
  });
  return position;
}

/** The `count` ids in `candidates` nearest to `id`, nearest first. */
function nearestWithin(
  id: string,
  candidates: readonly string[],
  vectors: readonly number[][],
  position: ReadonlyMap<string, number>,
  count: number,
): string[] {
  const hereIndex = position.get(id);
  const here = hereIndex === undefined ? undefined : vectors[hereIndex];
  if (here === undefined) return [];
  return candidates
    .filter((other) => other !== id)
    .map((other) => {
      const otherIndex = position.get(other) ?? 0;
      const vector = vectors[otherIndex] ?? [];
      return {
        id: other,
        score: cosineSimilarity(here, vector),
        rank: otherIndex,
      };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.rank - b.rank;
    })
    .slice(0, count)
    .map((entry) => entry.id);
}
