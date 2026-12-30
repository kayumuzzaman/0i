/**
 * Chapter 33: forget one user in every store, keep a retention schedule, and prove both.
 *
 * Every store that can hold personal data is registered in a lineage registry with what
 * it holds and how long it may keep it. A write to an unregistered store is refused, so
 * the registry cannot fall behind the code. `forget` deletes, re-reads to verify, and
 * returns a receipt that names the person only by a keyed hash. The stores are in-memory
 * maps standing in for Postgres, pgvector, Redis and the rest. Prints the same lines as
 * deletion.py.
 */
import { createHmac } from "node:crypto";

// #region lineage
export interface Row {
  id: string;
  userId: string;
  createdAt: string; // YYYY-MM-DD
}
export interface StoreSpec {
  name: string;
  holds: string;
  retentionDays: number | null; // null: kept until the account is closed
  deletable: boolean; // false: a copy you cannot delete yourself, such as a provider's logs
}

const DAY = 86_400_000;
const days = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY;
const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY)
    .toISOString()
    .slice(0, 10);

export class LineageRegistry {
  readonly stores = new Map<
    string,
    { spec: StoreSpec; rows: Map<string, Row> }
  >();

  register(spec: StoreSpec): void {
    this.stores.set(spec.name, { spec, rows: new Map() });
  }

  write(store: string, row: Row): void {
    const entry = this.stores.get(store);
    if (!entry)
      throw new Error(
        `refused write to '${store}': not in the lineage registry`,
      );
    entry.rows.set(row.id, row);
  }

  count(store: string, userId: string): number {
    return [...(this.stores.get(store)?.rows.values() ?? [])].filter(
      (r) => r.userId === userId,
    ).length;
  }
}
// #endregion lineage

// #region forget
export interface ReceiptLine {
  store: string;
  removed: number;
  remaining: number;
  status: string;
}
export interface Receipt {
  subjectRef: string;
  requestedOn: string;
  lines: ReceiptLine[];
  complete: boolean;
}

/** The receipt names the person by HMAC(key, userId): findable by whoever holds the key, by nobody else. */
export function subjectRef(key: string, userId: string): string {
  return createHmac("sha256", key).update(userId).digest("hex").slice(0, 16);
}

export function forget(
  reg: LineageRegistry,
  userId: string,
  key: string,
  today: string,
): Receipt {
  const lines: ReceiptLine[] = [];
  for (const { spec, rows } of reg.stores.values()) {
    const mine = [...rows.values()].filter((r) => r.userId === userId);
    if (!spec.deletable) {
      const newest = mine
        .map((r) => r.createdAt)
        .sort()
        .at(-1);
      const until =
        newest && spec.retentionDays !== null
          ? addDays(newest, spec.retentionDays)
          : "-";
      lines.push({
        store: spec.name,
        removed: 0,
        remaining: mine.length,
        status: mine.length ? `expires by ${until}` : "nothing held",
      });
      continue;
    }
    for (const r of mine) rows.delete(r.id);
    const remaining = reg.count(spec.name, userId); // re-read: a delete is not done until a read says so
    lines.push({
      store: spec.name,
      removed: mine.length,
      remaining,
      status: remaining === 0 ? "verified" : "FAILED",
    });
  }
  const complete = lines.every(
    (l) => l.status === "verified" || l.status === "nothing held",
  );
  return {
    subjectRef: subjectRef(key, userId),
    requestedOn: today,
    lines,
    complete,
  };
}
// #endregion forget

// #region retention
/** Deletes every row older than its store's retention period; returns how many went from each store. */
export function sweep(
  reg: LineageRegistry,
  today: string,
): Map<string, number> {
  const removed = new Map<string, number>();
  for (const { spec, rows } of reg.stores.values()) {
    let n = 0;
    // A provider deletes by its own rule on the same schedule; there we drop only our record of it.
    if (spec.retentionDays !== null) {
      for (const r of [...rows.values()]) {
        if (days(r.createdAt, today) > spec.retentionDays) {
          rows.delete(r.id);
          n++;
        }
      }
    }
    removed.set(spec.name, n);
  }
  return removed;
}
// #endregion retention

export const STORES: StoreSpec[] = [
  {
    name: "postgres.users",
    holds: "profile",
    retentionDays: null,
    deletable: true,
  },
  {
    name: "postgres.messages",
    holds: "chat history",
    retentionDays: 365,
    deletable: true,
  },
  {
    name: "pgvector.chunks",
    holds: "embedded tickets",
    retentionDays: 365,
    deletable: true,
  },
  {
    name: "redis.sessions",
    holds: "recent turns",
    retentionDays: 1,
    deletable: true,
  },
  {
    name: "otel.traces",
    holds: "redacted spans",
    retentionDays: 30,
    deletable: true,
  },
  {
    name: "evals.golden",
    holds: "test cases",
    retentionDays: 180,
    deletable: true,
  },
  {
    name: "provider.logs",
    holds: "prompts at the API",
    retentionDays: 30,
    deletable: false,
  },
];

export function seed(): LineageRegistry {
  const reg = new LineageRegistry();
  for (const s of STORES) reg.register(s);
  const rows: [string, string, string, string][] = [
    ["postgres.users", "u1", "u-77192", "2025-03-02"],
    ["postgres.users", "u2", "u-10001", "2024-11-20"],
    ["postgres.messages", "m1", "u-77192", "2025-10-01"],
    ["postgres.messages", "m2", "u-77192", "2026-12-20"],
    ["postgres.messages", "m3", "u-10001", "2026-12-21"],
    ["pgvector.chunks", "c1", "u-77192", "2025-10-01"],
    ["pgvector.chunks", "c2", "u-77192", "2026-12-20"],
    ["pgvector.chunks", "c3", "u-77192", "2026-12-20"],
    ["redis.sessions", "s1", "u-77192", "2026-12-27"],
    ["redis.sessions", "s2", "u-10001", "2026-12-24"],
    ["otel.traces", "t1", "u-77192", "2026-12-20"],
    ["otel.traces", "t2", "u-10001", "2026-10-02"],
    ["evals.golden", "e1", "u-77192", "2026-08-14"],
    ["provider.logs", "p1", "u-77192", "2026-12-20"],
  ];
  for (const [store, id, userId, createdAt] of rows)
    reg.write(store, { id, userId, createdAt });
  return reg;
}

function lineageDemo(): string[] {
  const reg = seed();
  const out = STORES.map(
    (s) =>
      `${s.name.padEnd(18)} ${s.holds.padEnd(19)} keep ${s.retentionDays === null ? "until closed" : `${s.retentionDays} day${s.retentionDays === 1 ? "" : "s"}`}${s.deletable ? "" : ", not ours to delete"}`,
  );
  try {
    reg.write("debug.dump", {
      id: "d1",
      userId: "u-77192",
      createdAt: "2026-12-27",
    });
  } catch (e) {
    out.push((e as Error).message);
  }
  return out;
}

function forgetDemo(): string[] {
  const reg = seed();
  const receipt = forget(reg, "u-77192", "kestrel-receipt-key", "2026-12-27");
  const out = [
    `subject ${receipt.subjectRef}, requested ${receipt.requestedOn}`,
  ];
  for (const l of receipt.lines)
    out.push(
      `  ${l.store.padEnd(18)} removed ${l.removed}, remaining ${l.remaining}: ${l.status}`,
    );
  out.push(
    `complete: ${receipt.complete}; raw user id in receipt: ${JSON.stringify(receipt).includes("u-77192")}`,
  );
  out.push(
    `other user untouched: ${[...reg.stores.keys()].reduce((n, s) => n + reg.count(s, "u-10001"), 0)} rows`,
  );
  return out;
}

function retentionDemo(): string[] {
  const removed = sweep(seed(), "2026-12-27");
  return [...removed].map(
    ([store, n]) => `${store.padEnd(18)} expired rows removed: ${n}`,
  );
}

const SECTIONS: Record<string, [string, () => string[]]> = {
  lineage: ["The lineage registry", lineageDemo],
  forget: ["Forget u-77192 everywhere, then read back", forgetDemo],
  retention: ["Retention sweep on 2026-12-27", retentionDemo],
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(SECTIONS);
  wanted.forEach((key, i) => {
    const [title, demo] = SECTIONS[key];
    console.log(`${i ? "\n" : ""}== ${title} ==`);
    for (const line of demo()) console.log(line);
  });
}
