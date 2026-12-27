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

/**
 * Deterministic points in [-1, 1), from a linear congruential generator.
 *
 * The shipped corpus has 40 documents, fewer than a typical search width, so
 * a full scan passes every test written on it. These 500 points are many more
 * than the width, so only a real graph walk can answer without looking at
 * most of them. The Python tests use the same generator and the same seeds.
 */
function syntheticPoints(
  count: number,
  dimensions: number,
  seed: number,
): number[][] {
  let state = seed;
  const points: number[][] = [];
  for (let i = 0; i < count; i += 1) {
    const point: number[] = [];
    for (let d = 0; d < dimensions; d += 1) {
      // Math.imul keeps the low 32 bits exactly, so this is Python's
      // (state * 1103515245 + 12345) % 2**31.
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      point.push(state / 1073741824 - 1);
    }
    points.push(point);
  }
  return points;
}

const LARGE_VECTORS = syntheticPoints(500, 8, 13);
const LARGE_IDS = LARGE_VECTORS.map(
  (_, position) => `P${String(position).padStart(3, "0")}`,
);
const LARGE_QUERIES = syntheticPoints(20, 8, 777);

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
      for (const [layer, bucket] of Object.entries(
        graph.neighbours[id] ?? {},
      )) {
        // The documents on this layer nearest to `id`, in order. An edge
        // must be drawn from the near ones, never from the far end of the
        // layer.
        const byDistance = IDS.filter(
          (other) => other !== id && layerOf(graph, other) >= Number(layer),
        ).sort((a, b) => distanceBetween(id, a) - distanceBetween(id, b));
        for (const other of bucket) {
          expect(
            byDistance,
            `${id} links to ${other} on layer ${layer}, but ${other} is not on that layer`,
          ).toContain(other);
          expect(
            byDistance.indexOf(other),
            `${id} and ${other} are linked on layer ${layer} but are far apart`,
          ).toBeLessThan(HNSW_M);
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
    // Every step names the layer it happened on and the candidates it looked
    // at, and every candidate is on that layer.
    for (const step of trace.steps) {
      expect(step.layer).toBeGreaterThanOrEqual(0);
      expect(step.visited.length).toBeGreaterThan(0);
      for (const id of step.visited) {
        expect(IDS).toContain(id);
        expect(
          layerOf(graph, id),
          `${id} was visited on layer ${step.layer}, which it is not on`,
        ).toBeGreaterThanOrEqual(step.layer);
      }
    }
    // The walk starts on the top layer, and each layer starts where the layer
    // above it finished.
    expect(trace.steps[0]?.layer).toBe(graph.levels - 1);
    for (let i = 1; i < trace.steps.length; i += 1) {
      expect(trace.steps[i]?.entry).toBe(trace.steps[i - 1]?.best);
    }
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

describe("an HNSW index larger than its search width", () => {
  // On 500 points a scan, or a single flat layer, can no longer pass.
  it("builds a hierarchy whose upper layers are sparser", () => {
    const graph = buildHnsw(LARGE_VECTORS, LARGE_IDS);
    expect(
      graph.levels,
      "500 points should need several layers",
    ).toBeGreaterThanOrEqual(3);
    const sizes: number[] = [];
    for (let layer = 0; layer < graph.levels; layer += 1) {
      sizes.push(LARGE_IDS.filter((id) => layerOf(graph, id) >= layer).length);
    }
    expect(sizes[0]).toBe(LARGE_IDS.length);
    for (let layer = 1; layer < graph.levels; layer += 1) {
      const here = sizes[layer] ?? 0;
      const below = sizes[layer - 1] ?? 0;
      expect(here, `layer ${layer} is empty`).toBeGreaterThan(0);
      expect(
        here,
        `layer ${layer} holds ${here} documents and the layer below it ${below}: each layer must be sparser`,
      ).toBeLessThan(below);
    }
  });

  it("links a document only to documents on the same layer", () => {
    const graph = buildHnsw(LARGE_VECTORS, LARGE_IDS);
    for (const id of LARGE_IDS) {
      for (const [layer, bucket] of Object.entries(
        graph.neighbours[id] ?? {},
      )) {
        for (const other of bucket) {
          expect(
            layerOf(graph, other),
            `${id} links to ${other} on layer ${layer}, but ${other}'s top layer is ${layerOf(graph, other)}`,
          ).toBeGreaterThanOrEqual(Number(layer));
        }
      }
    }
  });

  it("looks at fewer than half the points", () => {
    const graph = buildHnsw(LARGE_VECTORS, LARGE_IDS);
    let total = 0;
    for (const query of LARGE_QUERIES) {
      const trace = searchHnsw(graph, query, 10);
      const seen = new Set(trace.steps.flatMap((step) => step.visited));
      total += seen.size;
    }
    const average = total / LARGE_QUERIES.length;
    expect(
      average,
      `the search looked at ${average.toFixed(0)} of ${LARGE_IDS.length} points on average: that is close to a full scan`,
    ).toBeLessThan(LARGE_IDS.length / 2);
  });

  it("still finds nearly all of the true nearest neighbours", () => {
    const graph = buildHnsw(LARGE_VECTORS, LARGE_IDS);
    let recall = 0;
    for (const query of LARGE_QUERIES) {
      const found = new Set(hnswSearch(graph, query, 10).map((hit) => hit.id));
      const exact = exactIds(query, LARGE_VECTORS, LARGE_IDS, 10);
      recall += exact.filter((id) => found.has(id)).length / 10;
    }
    expect(recall / LARGE_QUERIES.length).toBeGreaterThanOrEqual(0.9);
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
