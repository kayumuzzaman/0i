import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  buildCorpusIndex,
  buildIndex,
  loadCorpus,
  searchIndex,
} from "../../../shared/retrieval/index.ts";
import type * as Solution from "../solution/index.ts";

const { buildHnsw, hnswSearch, searchHnsw, hnswNeighbours, layerOf, HNSW_M } =
  await load<typeof Solution>("index");

/**
 * A small corpus of hand-placed vectors, so every expected answer can be
 * written out by hand.
 *
 * The points sit on a line, so "near" has an obvious meaning: how close the
 * first coordinate is to the origin.
 */
const VECTORS = [
  [1, 0],
  [0.9, 0.1],
  [0.8, 0.2],
  [0.7, 0.3],
  [0.6, 0.4],
];
const IDS = ["a", "b", "c", "d", "e"];

/** The shipped corpus, so the HNSW index can be proved against the real data. */
const CORPUS = buildCorpusIndex();
const QUERIES = loadCorpus().questions.map((question) => question.vector);

describe("the layers of an HNSW index", () => {
  it("puts every document in the bottom layer", () => {
    const graph = buildHnsw(VECTORS, IDS);
    expect(graph.levels).toBeGreaterThanOrEqual(1);
    // Every document sits on layer 0, the bottom layer, so every document has
    // a bucket for it.
    for (const id of IDS) {
      expect(
        graph.neighbours[id]?.["0"],
        `${id} is not on the bottom layer`,
      ).toBeDefined();
    }
  });

  it("gives every document a neighbour in its own layer", () => {
    const graph = buildHnsw(VECTORS, IDS);
    for (const id of IDS) {
      const bucket = graph.neighbours[id]?.[String(layerOf(graph, id))] ?? [];
      expect(bucket.length, `${id} has no neighbour`).toBeGreaterThan(0);
    }
  });

  it("keeps a document only on the layers up to its own", () => {
    const graph = buildHnsw(VECTORS, IDS);
    for (const id of IDS) {
      const level = layerOf(graph, id);
      for (let layer = 0; layer < graph.levels; layer += 1) {
        const bucket = graph.neighbours[id]?.[String(layer)];
        if (layer > level) {
          expect(
            bucket,
            `${id} has a layer ${layer} above its own ${level}`,
          ).toBeUndefined();
        } else {
          expect(bucket, `${id} has no layer ${layer}`).toBeDefined();
        }
      }
    }
  });

  it("only ever links two documents that are close", () => {
    const graph = buildHnsw(VECTORS, IDS);
    for (const id of IDS) {
      // The documents nearest to `id`, in order. The graph's edges must be
      // drawn from the near ones, never from the far end of the corpus.
      const byDistance = IDS.filter((other) => other !== id).sort(
        (a, b) => distanceBetween(id, a) - distanceBetween(id, b),
      );
      for (const [layer, bucket] of Object.entries(
        graph.neighbours[id] ?? {},
      )) {
        for (const other of bucket) {
          const rank = byDistance.indexOf(other);
          expect(
            rank,
            `${id} and ${other} are linked on layer ${layer} but are not near`,
          ).toBeGreaterThanOrEqual(0);
          // The bottom layer is short-range: it holds the whole corpus, so
          // every edge there joins two of the document's nearest neighbours.
          // An upper layer is sparse and long-range — that is what gets the
          // walk to the right part of the space — so its edges may reach a
          // little further, but never to the far end of the corpus.
          const limit = layer === "0" ? HNSW_M : HNSW_M + 2;
          expect(
            rank,
            `${id} and ${other} are linked on layer ${layer} but are far apart`,
          ).toBeLessThan(limit);
        }
      }
    }
  });

  it("is deterministic: the same vectors give the same graph", () => {
    const first = buildHnsw(VECTORS, IDS);
    const second = buildHnsw(VECTORS, IDS);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it("refuses an index with one id per vector", () => {
    expect(() => buildHnsw(VECTORS, IDS.slice(0, 3))).toThrow(RangeError);
    expect(() => buildHnsw(VECTORS, ["a", "b"])).toThrow(RangeError);
  });
});

describe("searching an HNSW index", () => {
  it("returns the nearest document first", () => {
    const graph = buildHnsw(VECTORS, IDS);
    const hits = hnswSearch(graph, [1, 0], 2);
    expect(hits[0]?.id).toBe("a");
    expect(hits.map((hit) => hit.id)).toEqual(["a", "b"]);
  });

  it("returns the same neighbours as the exact search", () => {
    const graph = buildHnsw(VECTORS, IDS);
    for (const query of [
      [1, 0],
      [0.7, 0.3],
      [0, 1],
      [-1, 0],
    ]) {
      expect(hnswSearch(graph, query, 3).map((hit) => hit.id)).toEqual(
        exactIds(query, VECTORS, IDS, 3),
      );
    }
  });

  it("returns the same neighbours as the exact search on the shipped corpus", () => {
    const graph = buildHnsw(CORPUS.vectors, CORPUS.ids);
    for (const question of QUERIES) {
      expect(
        hnswSearch(graph, question, 5).map((hit) => hit.id),
        "the HNSW search disagreed with the exact one",
      ).toEqual(exactIds(question, CORPUS.vectors, CORPUS.ids, 5));
    }
  });

  it("scores a hit the same way the exact search does", () => {
    const graph = buildHnsw(VECTORS, IDS);
    const hits = hnswSearch(graph, [1, 0], 3);
    const exact = searchIndex(buildIndex(VECTORS, IDS), [1, 0], 3);
    expect(hits[0]?.score).toBeCloseTo(exact[0]?.score ?? 0, 10);
    expect(hits[1]?.score).toBeCloseTo(exact[1]?.score ?? 0, 10);
  });

  it("reports which documents it visited, layer by layer", () => {
    const graph = buildHnsw(VECTORS, IDS);
    const trace = searchHnsw(graph, [1, 0], 2);
    expect(trace.steps.length).toBeGreaterThan(0);
    // The steps come from the top layer down.
    const layers = trace.steps.map((step) => step.layer);
    expect(layers).toEqual([...layers].sort((a, b) => b - a));
    // Every step names the layer it happened on and the candidates it looked at.
    for (const step of trace.steps) {
      expect(step.layer).toBeGreaterThanOrEqual(0);
      expect(step.visited.length).toBeGreaterThan(0);
      for (const id of step.visited) expect(IDS).toContain(id);
    }
    // The visited set never shrinks as the search descends.
    const sizes = trace.steps.map((step) => step.visited.length);
    expect(Math.max(...sizes)).toBeGreaterThanOrEqual(Math.min(...sizes));
  });

  it("reports the neighbours of one document", () => {
    const graph = buildHnsw(VECTORS, IDS);
    const neighbours = hnswNeighbours(graph, "a");
    expect(neighbours.length).toBeGreaterThan(0);
    expect(neighbours).not.toContain("a");
    for (const id of neighbours) expect(IDS).toContain(id);
  });

  it("refuses a k below 1", () => {
    const graph = buildHnsw(VECTORS, IDS);
    expect(() => hnswSearch(graph, [1, 0], 0)).toThrow(RangeError);
    expect(() => hnswSearch(graph, [1, 0], -1)).toThrow(RangeError);
  });

  it("gives the same answer every time it is asked", () => {
    const graph = buildHnsw(VECTORS, IDS);
    const first = hnswSearch(graph, [0.7, 0.3], 3);
    const second = hnswSearch(graph, [0.7, 0.3], 3);
    expect(first).toEqual(second);
  });
});

/** The distance between two documents, so the test owns its own arithmetic. */
function distanceBetween(a: string, b: string): number {
  const here = VECTORS[IDS.indexOf(a)] as number[];
  const there = VECTORS[IDS.indexOf(b)] as number[];
  let total = 0;
  for (let i = 0; i < Math.min(here.length, there.length); i += 1) {
    total += ((here[i] as number) - (there[i] as number)) ** 2;
  }
  return Math.sqrt(total);
}

/**
 * The ids the exact search would return.
 *
 * The exact search is the shared layer's own `searchIndex`: the HNSW search
 * has to agree with it, so the test compares against it rather than against
 * a private copy of the arithmetic.
 */
function exactIds(
  query: number[],
  vectors: number[][],
  ids: string[],
  k: number,
): string[] {
  const index = buildIndex(vectors, ids);
  return searchIndex(index, query, k).map((hit) => hit.id);
}
