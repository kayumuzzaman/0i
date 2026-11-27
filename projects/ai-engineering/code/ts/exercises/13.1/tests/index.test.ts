import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { filterSearch } = await load<typeof Solution>("index");

/**
 * A small index, so every expected answer can be written out by hand.
 *
 * "a" and "b" are the query's nearest neighbours; "c" is further away and
 * "d" is in the other direction entirely.
 */
const VECTORS = [
  [1, 0],
  [0.9, 0.1],
  [0, 1],
  [-1, 0],
];
const IDS = ["a", "b", "c", "d"];
const TENANTS = [
  "kestrel-platform",
  "kestrel-platform",
  "kestrel-commerce",
  "kestrel-commerce",
];
const GROUPS = [
  ["engineering"],
  ["engineering", "support"],
  ["finance"],
  ["security"],
];

function index() {
  return {
    ids: IDS,
    vectors: VECTORS,
    tenants: TENANTS,
    accessGroups: GROUPS,
  };
}

it("returns every document when the reader is in every group", () => {
  const report = filterSearch(index(), [1, 0], 4, [
    "engineering",
    "support",
    "finance",
    "security",
  ]);
  expect(report.kept.map((entry) => entry.id)).toEqual(["a", "b", "c", "d"]);
  expect(report.dropped).toEqual([]);
  expect(report.countBefore).toBe(4);
  expect(report.countAfter).toBe(4);
});

it("keeps only the documents the reader's groups allow", () => {
  const report = filterSearch(index(), [1, 0], 4, ["engineering"]);
  expect(report.kept.map((entry) => entry.id)).toEqual(["a", "b"]);
  expect(report.dropped.map((entry) => entry.id)).toEqual(["c", "d"]);
  expect(report.countBefore).toBe(4);
  expect(report.countAfter).toBe(2);
});

it("drops a document the reader cannot read, even when it is the nearest one", () => {
  // "c" is nearer than "d" but is finance-only, so a support reader loses it.
  const report = filterSearch(index(), [1, 0], 4, ["support"]);
  expect(report.kept.map((entry) => entry.id)).toEqual(["b"]);
  expect(report.dropped.map((entry) => entry.id)).toContain("c");
});

it("keeps a document that shares any one of its groups with the reader", () => {
  // "b" is readable by engineering and by support, so either one is enough.
  const engineering = filterSearch(index(), [1, 0], 4, ["engineering"]);
  const support = filterSearch(index(), [1, 0], 4, ["support"]);
  expect(engineering.kept.map((entry) => entry.id)).toEqual(["a", "b"]);
  expect(support.kept.map((entry) => entry.id)).toEqual(["b"]);
  // "b" survives both readers: one shared group is enough.
  expect(support.kept.map((entry) => entry.id)).toContain("b");
});

it("denies everything to a reader with no groups", () => {
  const report = filterSearch(index(), [1, 0], 4, []);
  expect(report.kept).toEqual([]);
  expect(report.countAfter).toBe(0);
  expect(report.countBefore).toBe(4);
});

it("denies a document with no recorded access groups, and to a reader with none", () => {
  const withUnknown = {
    ids: ["a", "b"],
    vectors: [
      [1, 0],
      [0, 1],
    ],
    tenants: ["kestrel-platform", "kestrel-platform"],
    accessGroups: [["engineering"], undefined],
  };
  const report = filterSearch(withUnknown, [1, 0], 2, ["engineering"]);
  expect(report.kept.map((entry) => entry.id)).toEqual(["a"]);
  expect(report.dropped.map((entry) => entry.id)).toEqual(["b"]);
});

it("reports the score of every document it kept, best first", () => {
  const report = filterSearch(index(), [1, 0], 4, ["engineering"]);
  expect(report.kept[0]?.score).toBeCloseTo(1, 10);
  expect(report.kept[1]?.score).toBeCloseTo(0.9 / Math.sqrt(0.82), 10);
});

it("reports the dropped documents with the reason they were dropped", () => {
  const report = filterSearch(index(), [1, 0], 4, ["engineering"]);
  const dropped = report.dropped.find((entry) => entry.id === "c");
  expect(dropped?.reason).toBe("no shared access group");
  expect(report.dropped.find((entry) => entry.id === "d")?.reason).toBe(
    "no shared access group",
  );
});

it("says a document in another tenant was dropped for its tenant", () => {
  const report = filterSearch(index(), [1, 0], 4, ["finance", "security"], {
    tenantId: "kestrel-commerce",
  });
  // The reader is in the Commerce tenant, so the platform documents go.
  expect(report.kept.map((entry) => entry.id)).toEqual(["c", "d"]);
  expect(report.dropped.find((entry) => entry.id === "a")?.reason).toBe(
    "another tenant",
  );
  expect(report.dropped.find((entry) => entry.id === "b")?.reason).toBe(
    "another tenant",
  );
});

it("refuses a k below 1", () => {
  expect(() => filterSearch(index(), [1, 0], 0, ["engineering"])).toThrow(
    RangeError,
  );
  expect(() => filterSearch(index(), [1, 0], -1, ["engineering"])).toThrow(
    RangeError,
  );
});

it("returns the same answer every time it is asked", () => {
  const first = filterSearch(index(), [1, 0], 4, ["engineering"]);
  const second = filterSearch(index(), [1, 0], 4, ["engineering"]);
  expect(first.kept).toEqual(second.kept);
  expect(first.dropped).toEqual(second.dropped);
});
