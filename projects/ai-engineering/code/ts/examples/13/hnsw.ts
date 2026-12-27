/**
 * EXAMPLE: a step-through of an HNSW search.
 *
 * The exact search compares the query with every document. HNSW does not: it
 * walks a **stack of layers of graphs**, from the sparse top layer down to
 * the dense bottom one, and only ever looks at a document that a link points
 * at.
 *
 * This example prints that walk, layer by layer: the document the walk
 * started from, every document it looked at, and the document it finished
 * on. It then checks the HNSW search against the shared layer's exact
 * search, on the shipped corpus.
 *
 * The graph and the similarity both come from the one shared retrieval layer
 * (`shared/retrieval`), so the scores are the same numbers the rest of the
 * book quotes. The lab re-exports the same functions.
 *
 * Run it:
 *
 *   pnpm exec tsx examples/13/hnsw.ts
 *
 * The Python twin is `code/py/examples/13/hnsw.py`; the two print the same
 * lines, so the recording in `hnsw.txt` holds for both.
 */

import {
  buildCorpusIndex,
  buildIndex,
  buildHnsw,
  embed,
  hnswNeighbours,
  layerOf,
  loadCorpus,
  searchHnsw,
  searchIndex,
} from "../../shared/retrieval/index.ts";

/** The question the example searches for. */
const QUESTION = "How long is a Kestrel export download link valid?";

/** How many neighbours the walk asks for. */
const K = 5;

// #region walk
const _corpus = loadCorpus();
const index = buildCorpusIndex();
const graph = buildHnsw(index.vectors, index.ids);

console.log(
  "EXAMPLE data: the shipped Kestrel corpus, with precomputed vectors.",
);
console.log("shared/retrieval holds the embedding and the similarity.");
console.log("");

console.log(`Documents in the corpus: ${index.ids.length}`);
console.log(`Layers in the HNSW graph: ${graph.levels}`);
console.log("");

// Cumulative membership: a document whose top layer is L is also present on
// every layer below L. Counting only top layers used to undercount the floor.
console.log("Documents present on each layer (cumulative):");
for (let level = graph.levels - 1; level >= 0; level -= 1) {
  const count = index.ids.filter((id) => layerOf(graph, id) >= level).length;
  console.log(
    `  layer ${level}: ${count} ${count === 1 ? "document" : "documents"}`,
  );
}
console.log(
  `Every link joins two documents on the same layer. The bottom-layer beam is HNSW_EF = 64, wider than this ${index.ids.length}-document corpus, so on this corpus the floor visits every document.`,
);
console.log("");

// The embedding is a lookup over the corpus's own precomputed vectors. No
// model runs here.
const query = embed(QUESTION);
console.log(`Query: ${QUESTION}`);
console.log("");

const trace = searchHnsw(graph, query, K);
console.log(`The walk, from the top layer down (${K} results asked for):`);
for (const step of trace.steps) {
  console.log(
    `  Layer ${step.layer}: entered at ${step.entry}, finished at ${step.best}`,
  );
  console.log(
    `    visited (${step.visited.length}): ${step.visited.join(", ")}`,
  );
}
console.log("");

console.log("The neighbours of the document the walk started from:");
const start = trace.steps[0]?.entry ?? index.ids[0] ?? "";
for (const neighbour of hnswNeighbours(graph, start)) {
  console.log(`  ${neighbour}`);
}
console.log("");

console.log("The HNSW search and the exact search agree:");
const approximate = trace.hits.map((hit) => hit.id);
const exact = searchIndex(index, query, K).map((hit) => hit.id);
for (const [position, id] of approximate.entries()) {
  console.log(
    `  ${position + 1}. ${id}  ${id === exact[position] ? "same" : "DIFFERENT"}`,
  );
}
console.log(
  `  The HNSW search and the exact search agree: ${
    approximate.join(",") === exact.join(",") ? "yes" : "no"
  }`,
);
// #endregion walk

// #region scale
/** Deterministic points in [-1, 1), from a linear congruential generator. */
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
      // Math.imul keeps the low 32 bits exactly: Python's
      // (state * 1103515245 + 12345) % 2**31.
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      point.push(state / 1073741824 - 1);
    }
    points.push(point);
  }
  return points;
}

const POINTS = syntheticPoints(500, 8, 13);
const POINT_IDS = POINTS.map(
  (_, position) => `P${String(position).padStart(3, "0")}`,
);
const QUERIES = syntheticPoints(20, 8, 777);
const bigGraph = buildHnsw(POINTS, POINT_IDS);
const bigIndex = buildIndex(POINTS, POINT_IDS);

console.log("");
console.log(
  "EXAMPLE data: 500 synthetic points in 8 dimensions, the ones exercise 13.2 tests on.",
);
console.log(`Layers in the HNSW graph: ${bigGraph.levels}`);
const sizes: number[] = [];
for (let level = bigGraph.levels - 1; level >= 0; level -= 1) {
  sizes.push(POINT_IDS.filter((id) => layerOf(bigGraph, id) >= level).length);
}
console.log(`Documents present on each layer, top down: ${sizes.join(", ")}`);
console.log(`Averages over ${QUERIES.length} queries, 10 results each:`);
console.log("  ef   points looked at   recall@10");
for (const ef of [10, 16, 32, 64]) {
  let lookedAt = 0;
  let found = 0;
  for (const point of QUERIES) {
    const walk = searchHnsw(bigGraph, point, 10, ef);
    lookedAt += new Set(walk.steps.flatMap((step) => step.visited)).size;
    const truth = new Set(
      searchIndex(bigIndex, point, 10).map((hit) => hit.id),
    );
    found += walk.hits.filter((hit) => truth.has(hit.id)).length;
  }
  console.log(
    `  ${String(ef).padEnd(4)} ${(lookedAt / QUERIES.length).toFixed(1).padStart(6)} of ${POINTS.length}      ${(found / (10 * QUERIES.length)).toFixed(2)}`,
  );
}
// #endregion scale
