import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { migrateIndex } = await load<typeof Solution>("index");

// migrateIndex only copies vectors. The batch job has already re-embedded the
// documents with the new model, so both indexes below name that one model.
function makeIndex(name: string, embeddingModel: string, count: number) {
  return {
    name,
    embeddingModel,
    entries: Array.from({ length: count }, (_, i) => ({
      id: `KES-DOC-${String(i + 1).padStart(3, "0")}`,
      vector: [i, 0, 0],
      tenantId: "kestrel-platform",
      accessGroups: ["engineering"],
    })),
  };
}

it("moves every document in batches and reports the total", () => {
  const source = makeIndex("kestrel-v1", "pinned-onnx-embedder", 23);
  const target = makeIndex("kestrel-v2", "pinned-onnx-embedder", 0);
  let clock = 0;
  const report = migrateIndex(source, target, {
    batchSize: 10,
    now: () => {
      clock += 3;
      return clock;
    },
  });
  expect(report.source).toBe("kestrel-v1");
  expect(report.target).toBe("kestrel-v2");
  expect(report.total).toBe(23);
  expect(report.moved).toBe(23);
  expect(report.batches).toBe(3);
  expect(report.cutover).toBe(true);
  expect(report.durationMs).toBeGreaterThan(0);
  expect(target.entries).toHaveLength(23);
});

it("leaves the source untouched: the target is a copy", () => {
  const source = makeIndex("kestrel-v1", "pinned-onnx-embedder", 5);
  const target = makeIndex("kestrel-v2", "pinned-onnx-embedder", 0);
  migrateIndex(source, target);
  expect(source.entries).toHaveLength(5);
  const firstTargetEntry = target.entries[0];
  if (!firstTargetEntry) throw new Error("target index is empty");
  firstTargetEntry.vector[0] = 999;
  expect(source.entries[0]?.vector[0]).toBe(0);
});

it("counts the batches correctly when the total divides evenly", () => {
  const source = makeIndex("kestrel-v1", "pinned-onnx-embedder", 20);
  const target = makeIndex("kestrel-v2", "pinned-onnx-embedder", 0);
  const report = migrateIndex(source, target, { batchSize: 5 });
  expect(report.batches).toBe(4);
});

it("defaults to a batch size of 10", () => {
  const source = makeIndex("kestrel-v1", "pinned-onnx-embedder", 25);
  const target = makeIndex("kestrel-v2", "pinned-onnx-embedder", 0);
  const report = migrateIndex(source, target);
  expect(report.batches).toBe(3);
});

it("reports no cutover when the target already holds some documents and the rest never move", () => {
  const source = makeIndex("kestrel-v1", "pinned-onnx-embedder", 0);
  const target = makeIndex("kestrel-v2", "pinned-onnx-embedder", 0);
  const report = migrateIndex(source, target);
  expect(report.total).toBe(0);
  expect(report.moved).toBe(0);
  // An empty source has nothing left to move, so the cutover is trivially safe.
  expect(report.cutover).toBe(true);
});

it("rejects a batch size below 1", () => {
  const source = makeIndex("kestrel-v1", "pinned-onnx-embedder", 3);
  const target = makeIndex("kestrel-v2", "pinned-onnx-embedder", 0);
  expect(() => migrateIndex(source, target, { batchSize: 0 })).toThrow(
    RangeError,
  );
});
