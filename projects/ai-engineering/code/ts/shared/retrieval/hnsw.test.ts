/**
 * The shared HNSW layer's own tests.
 *
 * The lab, the exercise and the example used to carry three copies of this
 * algorithm. There is now one implementation here, and these tests hold its
 * contract: a deterministic graph, short links, a top-down trace, and hits
 * that agree with the shared exact search on the shipped corpus.
 */
import { describe, expect, it } from "vitest";
import {
  buildHnsw,
  HNSW_EF,
  HNSW_M,
  hnswNeighbours,
  hnswSearch,
  layerOf,
  searchHnsw,
} from "./hnsw.ts";
import { buildCorpusIndex, embed, searchIndex } from "./index.ts";

const SMALL_VECTORS = [
  [1, 0],
  [0.9, 0.1],
  [0, 1],
  [-1, 0],
];
const SMALL_IDS = ["a", "b", "c", "d"];

describe("buildHnsw", () => {
  it("builds a deterministic graph with short links", () => {
    const first = buildHnsw(SMALL_VECTORS, SMALL_IDS);
    const second = buildHnsw(SMALL_VECTORS, SMALL_IDS);
    expect(first).toEqual(second);
    expect(first.levels).toBeGreaterThanOrEqual(1);
    expect(first.ids).toEqual(SMALL_IDS);
    for (const id of SMALL_IDS) {
      expect(layerOf(first, id)).toBeGreaterThanOrEqual(0);
      expect(layerOf(first, id)).toBeLessThan(first.levels);
      expect(hnswNeighbours(first, id).length).toBeLessThanOrEqual(HNSW_M);
    }
  });

  it("handles an empty corpus and refuses mismatched inputs", () => {
    expect(buildHnsw([], [])).toEqual({
      levels: 1,
      ids: [],
      vectors: [],
      levelsOf: {},
      neighbours: {},
    });
    expect(() => buildHnsw([[1]], ["a", "b"])).toThrow(RangeError);
    expect(() => buildHnsw([[1]], [1 as unknown as string])).toThrow(TypeError);
  });
});

describe("searchHnsw", () => {
  it("finds the same nearest neighbours as the shared exact search", () => {
    const index = buildCorpusIndex();
    const graph = buildHnsw(index.vectors, index.ids);
    for (const question of [
      "How long is a Kestrel export download link valid?",
    ]) {
      const query = embed(question);
      const k = 5;
      expect(hnswSearch(graph, query, k)).toEqual(
        searchIndex(index, query, k).map((row) => ({
          id: row.id,
          score: row.score,
        })),
      );
    }
  });

  it("reports a top-down trace that includes the beam's entry point", () => {
    const index = buildCorpusIndex();
    const graph = buildHnsw(index.vectors, index.ids);
    const query = embed("How long is a Kestrel export download link valid?");
    const trace = searchHnsw(graph, query, 5);
    expect(trace.hits.length).toBe(5);
    expect(trace.steps.length).toBe(graph.levels);
    for (let i = 0; i < trace.steps.length; i += 1) {
      const step = trace.steps[i];
      expect(step?.layer).toBe(graph.levels - 1 - i);
      expect(step?.visited[0]).toBe(step?.entry);
      expect(step?.best).toBeTypeOf("string");
    }
    expect(trace.steps.at(-1)?.best).toBe(trace.hits[0]?.id);
  });

  it("handles an empty graph and refuses k below one", () => {
    const empty = buildHnsw([], []);
    expect(searchHnsw(empty, [1, 0], 3)).toEqual({ hits: [], steps: [] });
    const graph = buildHnsw(SMALL_VECTORS, SMALL_IDS);
    expect(() => searchHnsw(graph, [1, 0], 0)).toThrow(RangeError);
    expect(() => searchHnsw(graph, [1, 0], HNSW_EF)).not.toThrow();
  });
});
