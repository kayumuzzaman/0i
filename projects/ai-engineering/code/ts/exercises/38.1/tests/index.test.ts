import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 38.1: Dual Index Migration", () => {
  it("tracks migration progress and forbids premature promotion", () => {
    const migrator = new exMod.DualIndexMigrator();
    migrator.insert("doc-1", [1, 0], [1, 0, 0]);
    migrator.insert("doc-2", [0, 1]); // missing v2 vector

    const p = migrator.progress();
    expect(p.totalDocs).toBe(2);
    expect(p.shadowMigrated).toBe(1);
    expect(p.percentage).toBe(50);

    expect(() => migrator.promoteShadow()).toThrow(/Cannot promote shadow/);

    // Complete migration
    migrator.migrateBatch([{ docId: "doc-2", v2Vec: [0, 1, 0] }]);
    expect(migrator.progress().percentage).toBe(100);

    migrator.promoteShadow();
    expect(migrator.activeModel).toBe("v2");
  });

  it("routes searches to promoted shadow store", () => {
    const migrator = new exMod.DualIndexMigrator();
    migrator.insert("doc-1", [0.9, 0.1], [0.1, 0.9, 0.0]);
    migrator.insert("doc-2", [0.1, 0.9], [0.9, 0.1, 0.0]);

    // Active model v1: query [1, 0] matches doc-1 highest
    const resV1 = migrator.search([1, 0]);
    expect(resV1[0]).toBe("doc-1");

    // Promote to v2
    migrator.promoteShadow();
    // In v2: doc-2 has vector [0.9, 0.1, 0.0], so query [1, 0, 0] matches doc-2 highest
    const resV2 = migrator.search([1, 0, 0]);
    expect(resV2[0]).toBe("doc-2");
  });

  it("does not count a shadow document that the primary index no longer has", () => {
    const migrator = new exMod.DualIndexMigrator();
    migrator.insert("doc-1", [1, 0], [1, 0, 0]);
    migrator.insert("doc-2", [0, 1]);
    migrator.migrateBatch([{ docId: "deleted-doc", v2Vec: [0, 1, 0] }]);

    expect(migrator.progress().shadowMigrated).toBe(1);
    expect(() => migrator.promoteShadow()).toThrow(/Cannot promote shadow/);
  });
});
