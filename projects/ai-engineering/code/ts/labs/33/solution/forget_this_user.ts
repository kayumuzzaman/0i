/**
 * Lab 33 Solution: Forget-This-User cascading deletion over real local stores.
 *
 * The stores are real files on disk under a per-run temporary directory, not
 * in-memory maps. A deletion writes a tombstone to every store *before* it
 * removes any record, then re-reads the store to verify the purge and returns
 * a receipt per store. There is no live Postgres, Redis or vector database in
 * this lab: those hosted systems are the seam a deployment substitutes for
 * FileStore; the cascade/verification logic is the real thing.
 */

import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface PiiScanResult {
  sanitized: string;
  piiTypes: string[];
}

export interface FairnessReport {
  ratio: number;
  /** Pairs in which the decision changed with the demographic marker. */
  flippedPairs: number;
  fair: boolean;
}

export interface StoreReceipt {
  store: string;
  purgedCount: number;
  receiptId: string;
  tombstoneId: string;
  cascadeId: string;
  verified: boolean;
  error?: string;
}

export interface DeletionAuditResult {
  receipts: StoreReceipt[];
  verified: boolean;
  cascadeId: string;
}

interface RecordRow {
  /** Whose record it is. A deletion matches this, never a part of the key. */
  owner: string;
  key: string;
  value: string;
}

interface Tombstone {
  userId: string;
  cascadeId: string;
  tombstoneId: string;
  recordCount: number;
  atMs: number;
}

export const STORE_NAMES = [
  "POSTGRES",
  "MESSAGES",
  "VECTOR_INDEX",
  "TRACES",
  "EVAL_SETS",
  "FINE_TUNING",
  "MEMORY",
  "CACHE",
] as const;

/** A durable, append-tombstone-then-delete local store. */
class FileStore {
  readonly dir: string;
  private readonly recordsPath: string;
  private readonly tombstonePath: string;

  failOnWrite = false;

  constructor(
    readonly name: string,
    root: string,
    readonly armed: boolean = false,
  ) {
    this.dir = join(root, name.toLowerCase());
    mkdirSync(this.dir, { recursive: true });
    this.recordsPath = join(this.dir, "records.json");
    this.tombstonePath = join(this.dir, "tombstones.jsonl");
    if (!existsSync(this.recordsPath)) writeFileSync(this.recordsPath, "[]");
    if (!existsSync(this.tombstonePath)) writeFileSync(this.tombstonePath, "");
  }

  writeRecords(rows: RecordRow[]): void {
    if (this.failOnWrite) throw new Error(`store ${this.name} write failed`);
    const scratch = join(this.dir, "records.json.tmp");
    writeFileSync(scratch, JSON.stringify(rows));
    renameSync(scratch, this.recordsPath);
  }

  readRecords(): RecordRow[] {
    return JSON.parse(readFileSync(this.recordsPath, "utf8")) as RecordRow[];
  }

  appendTombstone(t: Tombstone): void {
    if (this.failOnWrite) throw new Error(`store ${this.name} write failed`);
    writeFileSync(this.tombstonePath, `${JSON.stringify(t)}\n`, { flag: "a" });
  }

  hasTombstone(cascadeId: string, userId: string): boolean {
    const lines = readFileSync(this.tombstonePath, "utf8")
      .split("\n")
      .filter((line) => line.length > 0);
    return lines.some((line) => {
      const t = JSON.parse(line) as Tombstone;
      return t.cascadeId === cascadeId && t.userId === userId;
    });
  }
}

export class ForgetThisUserPipeline {
  readonly dataDir: string;
  private readonly stores = new Map<string, FileStore>();

  constructor(dataDir?: string, failingStores: readonly string[] = []) {
    this.dataDir = dataDir ?? mkdtempSync(join(tmpdir(), "forget-user-"));
    for (const name of STORE_NAMES) {
      this.stores.set(
        name,
        new FileStore(name, this.dataDir, failingStores.includes(name)),
      );
    }
  }

  /** Remove the temporary directory. Call from tests/programs that own it. */
  close(): void {
    rmSync(this.dataDir, { recursive: true, force: true });
  }

  seedUser(
    userId: string,
    name: string,
    messages: string[],
    chunkIds: string[],
    sessionKeys: string[],
  ): void {
    const rows: Record<string, Omit<RecordRow, "owner">[]> = {
      POSTGRES: [{ key: userId, value: name }],
      MESSAGES: messages.map((m, i) => ({
        key: `${userId}:msg:${i}`,
        value: m,
      })),
      VECTOR_INDEX: chunkIds.map((c) => ({ key: c, value: "embedding" })),
      TRACES: [
        { key: `${userId}:trace:1`, value: "query trace" },
        { key: `${userId}:trace:2`, value: "tool trace" },
      ],
      EVAL_SETS: [{ key: `${userId}:eval:1`, value: "labelled case" }],
      FINE_TUNING: [{ key: `${userId}:train:1`, value: "train example" }],
      MEMORY: [{ key: `${userId}:memory:1`, value: "long term memory" }],
      CACHE: sessionKeys.map((k) => ({ key: k, value: "session" })),
    };
    for (const [storeName, storeRows] of Object.entries(rows)) {
      const store = this.stores.get(storeName);
      if (!store) throw new Error(`unknown store ${storeName}`);
      store.writeRecords([
        ...store.readRecords(),
        ...storeRows.map((row) => ({ owner: userId, ...row })),
      ]);
    }
  }

  // Checkpoint 1: PII masking (regex detection, semantic replacement).
  redact(text: string): PiiScanResult {
    let sanitized = text;
    const piiTypes: string[] = [];
    const rules: Array<[string, RegExp, string]> = [
      [
        "API_KEY",
        /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g,
        "<REDACTED_API_KEY>",
      ],
      ["SSN", /\b\d{3}-\d{2}-\d{4}\b/g, "<REDACTED_SSN>"],
      [
        "EMAIL",
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
        "<REDACTED_EMAIL>",
      ],
    ];
    for (const [type, pattern, replacement] of rules) {
      if (pattern.test(sanitized)) {
        piiTypes.push(type);
        sanitized = sanitized.replace(pattern, replacement);
      }
    }
    return { sanitized, piiTypes };
  }

  // Checkpoint 2: counterfactual fairness: changed decisions, and the four-fifths rule.
  auditFairness(
    baselineInputs: string[],
    counterfactualInputs: string[],
    classifier: (txt: string) => boolean,
  ): FairnessReport {
    if (
      baselineInputs.length === 0 ||
      baselineInputs.length !== counterfactualInputs.length
    ) {
      // Nothing was compared, and that is not a pass.
      throw new Error("auditFairness needs pairs of inputs");
    }
    let approvalsA = 0;
    let approvalsB = 0;
    let flippedPairs = 0;
    for (let i = 0; i < baselineInputs.length; i++) {
      const approvedA = classifier(baselineInputs[i]);
      const approvedB = classifier(counterfactualInputs[i]);
      if (approvedA) approvalsA++;
      if (approvedB) approvalsB++;
      if (approvedA !== approvedB) flippedPairs++;
    }
    const rateA = approvalsA / baselineInputs.length;
    const rateB = approvalsB / counterfactualInputs.length;
    const minRate = Math.min(rateA, rateB);
    const maxRate = Math.max(rateA, rateB);
    const ratio = maxRate > 0 ? minRate / maxRate : 1.0;
    // No pair may flip. The ratio is a second, weaker measure: flips in opposite
    // directions cancel out in it.
    return { ratio, flippedPairs, fair: flippedPairs === 0 && ratio >= 0.8 };
  }

  // Checkpoint 3: tombstone cascade with per-store receipts and verification.
  forgetUser(userId: string): DeletionAuditResult {
    const cascadeId = randomUUID();
    const receipts: StoreReceipt[] = [];

    for (const name of STORE_NAMES) {
      const store = this.stores.get(name);
      if (!store) throw new Error(`unknown store ${name}`);
      store.failOnWrite = store.armed;
      const tombstoneId = `tomb_${name.toLowerCase()}_${cascadeId.slice(0, 8)}`;
      try {
        const before = store.readRecords();
        // The whole owner id: "usr_1" is also a part of "usr_10".
        const matches = (row: RecordRow) => row.owner === userId;
        const purgedCount = before.filter(matches).length;

        // 1. Record intent durably before touching live data.
        store.appendTombstone({
          userId,
          cascadeId,
          tombstoneId,
          recordCount: purgedCount,
          atMs: Date.now(),
        });

        // 2. Delete only the matching rows; keep everything else intact.
        store.writeRecords(before.filter((row) => !matches(row)));

        // 3. Verify from disk: no live row, tombstone present.
        const after = store.readRecords();
        const verified =
          !after.some(matches) && store.hasTombstone(cascadeId, userId);
        receipts.push({
          store: name,
          purgedCount,
          receiptId: `rcpt_${name.toLowerCase()}_${cascadeId.slice(0, 8)}`,
          tombstoneId,
          cascadeId,
          verified,
        });
      } catch (error) {
        receipts.push({
          store: name,
          purgedCount: 0,
          receiptId: `rcpt_${name.toLowerCase()}_${cascadeId.slice(0, 8)}`,
          tombstoneId,
          cascadeId,
          verified: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      receipts,
      verified:
        receipts.length === STORE_NAMES.length &&
        receipts.every((r) => r.verified),
      cascadeId,
    };
  }
}
