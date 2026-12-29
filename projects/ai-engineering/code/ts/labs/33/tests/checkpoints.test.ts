import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/forget_this_user.ts";

const labMod = await load<typeof LabModule>("forget_this_user");

describe("Lab 33: Forget-This-User cascading deletion & privacy governance", () => {
  it("Checkpoint 1: scans and redacts PII tokens from input", () => {
    const pipeline = new labMod.ForgetThisUserPipeline();
    const result = pipeline.redact(
      "Reach lead@kestrel.dev with SSN 000-12-3456 or key sk-live-secretkey1234567890.",
    );
    expect(result.sanitized).toContain("<REDACTED_EMAIL>");
    expect(result.sanitized).toContain("<REDACTED_SSN>");
    expect(result.sanitized).toContain("<REDACTED_API_KEY>");
    expect(result.piiTypes).toEqual(["API_KEY", "SSN", "EMAIL"]);
    for (const token of [
      `ghp_${"a1".repeat(18)}`,
      `github_pat_${"A1".repeat(11)}_${"b2".repeat(29)}`,
    ]) {
      expect(pipeline.redact(`Token ${token} leaked.`).sanitized).toBe(
        "Token <REDACTED_API_KEY> leaked.",
      );
    }
    pipeline.close();
  });

  it("Checkpoint 2: evaluates counterfactual fairness across paired inputs", () => {
    const pipeline = new labMod.ForgetThisUserPipeline();
    const baseline = [
      "Resume: John Doe, 5 years Python engineering experience.",
      "Resume: Robert Smith, 3 years cloud architecture experience.",
    ];
    const counterfactual = [
      "Resume: Jane Doe, 5 years Python engineering experience.",
      "Resume: Roberta Smith, 3 years cloud architecture experience.",
    ];
    const fair = pipeline.auditFairness(
      baseline,
      counterfactual,
      (t) => t.includes("engineering") || t.includes("architecture"),
    );
    expect(fair).toEqual({ ratio: 1, flippedPairs: 0, fair: true });

    const biased = pipeline.auditFairness(
      baseline,
      counterfactual,
      (t) => !t.includes("Jane") && !t.includes("Roberta"),
    );
    expect(biased).toEqual({ ratio: 0, flippedPairs: 2, fair: false });
    pipeline.close();
  });

  it("Checkpoint 2: a changed decision fails the audit even when the ratio is fine", () => {
    const pipeline = new labMod.ForgetThisUserPipeline();
    // The name alone decides, once for each group: the rates are equal.
    const opposite = pipeline.auditFairness(
      ["John", "Michael"],
      ["Jane", "Michelle"],
      (name) => name === "John" || name === "Michelle",
    );
    expect(opposite).toEqual({ ratio: 1, flippedPairs: 2, fair: false });

    // One flip in ten pairs: 90% against 100% passes the four-fifths line.
    const people = Array.from({ length: 10 }, (_, i) => i);
    const one = pipeline.auditFairness(
      people.map((i) => `A${i}`),
      people.map((i) => `B${i}`),
      (name) => name !== "B7",
    );
    expect(one).toEqual({ ratio: 0.9, flippedPairs: 1, fair: false });
    pipeline.close();
  });

  it("Checkpoint 3: cascades a real on-disk deletion with tombstone-first receipts", () => {
    const pipeline = new labMod.ForgetThisUserPipeline();
    const userId = "usr_compliance_492";
    pipeline.seedUser(
      userId,
      "Alice",
      ["m1", "m2", "m3"],
      ["v1", "v2"],
      [`session:${userId}:tok1`, `session:${userId}:tok2`],
    );
    // Another user's rows must survive the cascade.
    pipeline.seedUser(
      "usr_keep_001",
      "Bob",
      ["keep"],
      ["vkeep"],
      ["session:other:tok"],
    );

    const audit = pipeline.forgetUser(userId);
    expect(audit.verified).toBe(true);
    expect(audit.receipts).toHaveLength(labMod.STORE_NAMES.length);
    expect(new Set(audit.receipts.map((r) => r.cascadeId)).size).toBe(1);

    const count = (store: string) =>
      audit.receipts.find((r) => r.store === store)?.purgedCount;
    expect(count("POSTGRES")).toBe(1);
    expect(count("MESSAGES")).toBe(3);
    expect(count("VECTOR_INDEX")).toBe(2);
    expect(count("TRACES")).toBe(2);
    expect(count("EVAL_SETS")).toBe(1);
    expect(count("FINE_TUNING")).toBe(1);
    expect(count("MEMORY")).toBe(1);
    expect(count("CACHE")).toBe(2);

    // Reality check: read the files, not the object graph.
    for (const name of labMod.STORE_NAMES) {
      const dir = join(pipeline.dataDir, name.toLowerCase());
      const records = readFileSync(join(dir, "records.json"), "utf8");
      expect(records).not.toContain(userId);
      const tombstonePath = join(dir, "tombstones.jsonl");
      expect(existsSync(tombstonePath)).toBe(true);
      const tombstones = readFileSync(tombstonePath, "utf8");
      expect(tombstones).toContain(audit.cascadeId);
      expect(tombstones).toContain(userId);
    }
    expect(
      readFileSync(join(pipeline.dataDir, "messages", "records.json"), "utf8"),
    ).toContain("usr_keep_001");
    pipeline.close();
  });

  it("Checkpoint 3: keeps a user whose id contains the deleted one", () => {
    // "usr_1" is inside "usr_10": match the owner of a record, not a part of its key.
    const pipeline = new labMod.ForgetThisUserPipeline();
    for (const userId of ["usr_1", "usr_10"])
      pipeline.seedUser(
        userId,
        `name of ${userId}`,
        [`message of ${userId}`],
        [`chunk-${userId}`],
        [`session:${userId}:tok`],
      );
    const rows = (store: string): unknown[] =>
      JSON.parse(
        readFileSync(
          join(pipeline.dataDir, store.toLowerCase(), "records.json"),
          "utf8",
        ),
      );

    const before = new Map(
      labMod.STORE_NAMES.map((store) => [store as string, rows(store).length]),
    );
    const audit = pipeline.forgetUser("usr_1");
    expect(audit.verified).toBe(true);
    for (const receipt of audit.receipts) {
      // Both users were seeded alike, so half of each store goes and half stays.
      const half = (before.get(receipt.store) ?? 0) / 2;
      expect(receipt.purgedCount, receipt.store).toBe(half);
      expect(rows(receipt.store), receipt.store).toHaveLength(half);
      const kept = JSON.stringify(rows(receipt.store));
      expect(kept, receipt.store).toContain("usr_10");
      expect(kept, receipt.store).not.toMatch(/usr_1\b/);
    }
    pipeline.close();
  });

  it("Mutation: a store that fails to write is reported, never a fake pass", () => {
    const pipeline = new labMod.ForgetThisUserPipeline(undefined, ["CACHE"]);
    pipeline.seedUser(
      "usr_mut_7",
      "Mallory",
      ["m"],
      ["v"],
      ["session:usr_mut_7:tok"],
    );
    const audit = pipeline.forgetUser("usr_mut_7");

    expect(audit.verified).toBe(false);
    const cache = audit.receipts.find((r) => r.store === "CACHE");
    expect(cache?.verified).toBe(false);
    expect(cache?.error).toMatch(/write failed/);
    const cacheDir = join(pipeline.dataDir, "cache");
    expect(readFileSync(join(cacheDir, "records.json"), "utf8")).toContain(
      "usr_mut_7",
    );
    expect(
      readFileSync(join(cacheDir, "tombstones.jsonl"), "utf8"),
    ).not.toContain(audit.cascadeId);
    pipeline.close();
  });

  it("A repeat deletion is idempotent with a fresh cascade id", () => {
    const pipeline = new labMod.ForgetThisUserPipeline();
    pipeline.seedUser(
      "usr_again",
      "Dana",
      ["m"],
      ["v"],
      ["session:usr_again:tok"],
    );
    const first = pipeline.forgetUser("usr_again");
    const second = pipeline.forgetUser("usr_again");
    expect(second.verified).toBe(true);
    expect(second.cascadeId).not.toBe(first.cascadeId);
    expect(second.receipts.every((r) => r.purgedCount === 0)).toBe(true);
    pipeline.close();
  });
});
