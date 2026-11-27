import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 33.3: Data Lineage & Deletion Audit Coordinator", () => {
  it("tracks objects across multiple sinks and returns audit receipt with tombstone", () => {
    const coord = new exMod.DeletionCoordinator();
    coord.registerSink("sql");
    coord.registerSink("vector");
    coord.registerSink("cache");

    coord.recordUserObject("u1", "sql", "row_1");
    coord.recordUserObject("u1", "sql", "row_2");
    coord.recordUserObject("u1", "vector", "emb_1");

    const summary = coord.deleteUser("u1");
    expect(summary.tombstoneId).toContain("tombstone_u1");
    expect(summary.purgedBySink.sql).toBe(2);
    expect(summary.purgedBySink.vector).toBe(1);
    expect(summary.purgedBySink.cache).toBe(0);
  });
});
