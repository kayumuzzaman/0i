import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 42.3: Multi-Store Tombstone Auditor", () => {
  const validReceipt: ExModule.DeletionReceipt = {
    userId: "usr_9921",
    verified: true,
    completedAt: 1716000100,
    targets: [
      { store: "POSTGRES", tombstoneId: "pg_tb_01", purgedAt: 1716000090 },
      { store: "VECTOR_INDEX", tombstoneId: "vec_tb_02", purgedAt: 1716000095 },
      {
        store: "REDIS_CACHE",
        tombstoneId: "redis_tb_03",
        purgedAt: 1716000098,
      },
    ],
  };

  it("approves complete and verified receipts", () => {
    expect(exMod.auditTombstones(validReceipt)).toBe(true);
  });

  it("rejects unverified receipts or receipts missing stores", () => {
    expect(exMod.auditTombstones({ ...validReceipt, verified: false })).toBe(
      false,
    );

    const missingVector = {
      ...validReceipt,
      targets: validReceipt.targets.filter((t) => t.store !== "VECTOR_INDEX"),
    };
    expect(exMod.auditTombstones(missingVector)).toBe(false);
  });

  it("rejects a duplicate store, an empty tombstone and a late purge", () => {
    const [pg, vec, redis] = validReceipt.targets as [
      ExModule.TombstoneTarget,
      ExModule.TombstoneTarget,
      ExModule.TombstoneTarget,
    ];
    const duplicate = { ...validReceipt, targets: [pg, pg, redis] };
    expect(exMod.auditTombstones(duplicate)).toBe(false);
    const emptyTombstone = {
      ...validReceipt,
      targets: [pg, { ...vec, tombstoneId: "" }, redis],
    };
    expect(exMod.auditTombstones(emptyTombstone)).toBe(false);
    const late = {
      ...validReceipt,
      targets: [pg, vec, { ...redis, purgedAt: 1716000200 }],
    };
    expect(exMod.auditTombstones(late)).toBe(false);
  });
});
