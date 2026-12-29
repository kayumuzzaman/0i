import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");
type Sink = ExModule.Sink;

function setup() {
  const coord = new exMod.DeletionCoordinator("receipt-key");
  const sql: Sink = new Map();
  const vector: Sink = new Map();
  const cache: Sink = new Map();
  coord.registerSink("sql", sql);
  coord.registerSink("vector", vector);
  coord.registerSink("cache", cache);
  coord.recordUserObject("sql", "row_1", { userId: "u1", data: "profile" });
  coord.recordUserObject("sql", "row_2", { userId: "u1", data: "message" });
  coord.recordUserObject("sql", "row_3", { userId: "u2", data: "message" });
  coord.recordUserObject("vector", "emb_1", { userId: "u1", data: "chunk" });
  return { coord, sql, vector, cache };
}

describe("Exercise 33.3: deletion coordinator", () => {
  it("deletes the user's records from every sink and leaves others alone", () => {
    const { coord, sql, vector } = setup();
    const receipt = coord.deleteUser("u1");
    expect(receipt.purgedBySink).toEqual({ cache: 0, sql: 2, vector: 1 });
    expect([...sql.keys()]).toEqual(["row_3"]);
    expect(vector.size).toBe(0);
    expect(receipt.verified).toBe(true);
    expect(receipt.failedSinks).toEqual([]);
  });

  it("names the user only by a keyed hash", () => {
    const { coord } = setup();
    const receipt = coord.deleteUser("u1");
    const expected = createHmac("sha256", "receipt-key")
      .update("u1")
      .digest("hex")
      .slice(0, 16);
    expect(receipt.subjectRef).toBe(expected);
    expect(exMod.subjectRef("receipt-key", "u1")).toBe(expected);
    expect(JSON.stringify(receipt)).not.toContain("u1");
    expect(exMod.subjectRef("other-key", "u1")).not.toBe(expected);
  });

  it("refuses to track a copy in a sink it does not know", () => {
    const { coord } = setup();
    expect(() =>
      coord.recordUserObject("debug_dump", "x", { userId: "u1", data: "?" }),
    ).toThrow();
  });

  it("re-reads each sink, so a store that ignores deletes is caught", () => {
    class StickySink extends Map<string, ExModule.StoredRecord> {
      override delete(_key: string): boolean {
        return true; // claims success, deletes nothing
      }
    }
    const { coord } = setup();
    const replica = new StickySink();
    coord.registerSink("replica", replica);
    coord.recordUserObject("replica", "r1", { userId: "u1", data: "copy" });
    const receipt = coord.deleteUser("u1");
    expect(receipt.verified).toBe(false);
    expect(receipt.failedSinks).toEqual(["replica"]);
  });
});
