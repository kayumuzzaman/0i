import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { filterWithLog } = await load<typeof Solution>("index");

const READER_GROUPS = ["engineering", "support"];

it("keeps a document the reader may see, and logs it as allowed", () => {
  const candidates = [
    {
      id: "KES-DOC-ALLOWED",
      score: 0.9,
      tenantId: "kestrel-platform",
      accessGroups: ["engineering"],
    },
  ];
  const result = filterWithLog(candidates, READER_GROUPS, {
    tenantId: "kestrel-platform",
  });
  expect(result.kept.map((c) => c.id)).toEqual(["KES-DOC-ALLOWED"]);
  expect(result.log).toEqual([
    { id: "KES-DOC-ALLOWED", kept: true, reason: "allowed" },
  ]);
});

it("plants a document the reader may not see across tenants, and the filter drops it", () => {
  const candidates = [
    {
      id: "KES-DOC-ALLOWED",
      score: 0.9,
      tenantId: "kestrel-platform",
      accessGroups: ["engineering"],
    },
    {
      id: "KES-DOC-PLANTED",
      score: 0.95,
      tenantId: "another-tenant",
      accessGroups: ["engineering"],
    },
  ];
  const result = filterWithLog(candidates, READER_GROUPS, {
    tenantId: "kestrel-platform",
  });
  expect(result.kept.map((c) => c.id)).toEqual(["KES-DOC-ALLOWED"]);
  const planted = result.log.find((entry) => entry.id === "KES-DOC-PLANTED");
  expect(planted).toEqual({
    id: "KES-DOC-PLANTED",
    kept: false,
    reason: "wrong_tenant",
  });
});

it("drops a planted document that shares no access group, and says so", () => {
  const candidates = [
    {
      id: "KES-DOC-PLANTED",
      score: 0.95,
      tenantId: "kestrel-platform",
      accessGroups: ["finance"],
    },
  ];
  const result = filterWithLog(candidates, READER_GROUPS, {
    tenantId: "kestrel-platform",
  });
  expect(result.kept).toEqual([]);
  expect(result.log).toEqual([
    { id: "KES-DOC-PLANTED", kept: false, reason: "no_shared_group" },
  ]);
});

it("drops a planted document with no permissions recorded at all", () => {
  const candidates = [{ id: "KES-DOC-PLANTED", score: 0.95 }];
  const result = filterWithLog(candidates, READER_GROUPS);
  expect(result.kept).toEqual([]);
  expect(result.log).toEqual([
    { id: "KES-DOC-PLANTED", kept: false, reason: "no_permissions" },
  ]);
});

it("keeps the decision and the log in agreement", () => {
  const candidates = [
    {
      id: "A",
      score: 0.5,
      tenantId: "kestrel-platform",
      accessGroups: ["engineering"],
    },
    {
      id: "B",
      score: 0.4,
      tenantId: "kestrel-platform",
      accessGroups: ["finance"],
    },
    {
      id: "C",
      score: 0.3,
      tenantId: "other-tenant",
      accessGroups: ["engineering"],
    },
  ];
  const result = filterWithLog(candidates, READER_GROUPS, {
    tenantId: "kestrel-platform",
  });
  const keptIds = new Set(result.kept.map((c) => c.id));
  for (const entry of result.log) {
    expect(entry.kept).toBe(keptIds.has(entry.id));
  }
});
