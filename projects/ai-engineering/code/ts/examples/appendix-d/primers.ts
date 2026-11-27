import { DatabaseSync } from "node:sqlite";

export type Job = { title: string; limit: number };

// #region validation
export function parseJob(value: unknown): Job {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("job must be an object");
  }
  if (
    !("title" in value) ||
    typeof value.title !== "string" ||
    !value.title.trim()
  ) {
    throw new TypeError("title must be a nonempty string");
  }
  if (
    !("limit" in value) ||
    typeof value.limit !== "number" ||
    !Number.isInteger(value.limit) ||
    value.limit < 1 ||
    value.limit > 100
  ) {
    throw new TypeError("limit must be an integer from 1 to 100");
  }
  return { title: value.title.trim(), limit: value.limit };
}
// #endregion validation

// Pure application boundary, not an HTTP server or authentication system.
export function handleJob(
  method: string,
  body: unknown,
): { status: number; body: unknown } {
  if (method !== "POST")
    return { status: 405, body: { error: "method not allowed" } };
  try {
    return { status: 200, body: parseJob(body) };
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return { status: 400, body: { error: error.message } };
  }
}

// #region async
export async function orderedLabels(
  ids: readonly number[],
  fetchLabel: (id: number) => Promise<string>,
): Promise<string[]> {
  return Promise.all(ids.map(fetchLabel));
}
// #endregion async

// #region transaction
export function databaseDemo(title: string, fail = false) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE jobs (id INTEGER PRIMARY KEY, title TEXT NOT NULL);
      CREATE TABLE audit (job_id INTEGER NOT NULL REFERENCES jobs(id));
      PRAGMA foreign_keys = ON;`);
    db.exec("BEGIN");
    try {
      db.prepare("INSERT INTO jobs (id, title) VALUES (?, ?)").run(1, title);
      // Invalid foreign key deliberately exercises rollback after the first write.
      db.prepare("INSERT INTO audit (job_id) VALUES (?)").run(fail ? 999 : 1);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      if (!fail) throw error;
    }
    return {
      titles: db
        .prepare("SELECT title FROM jobs ORDER BY id")
        .all()
        .map((row) => row.title),
      audits: db.prepare("SELECT job_id FROM audit").all().length,
    };
  } finally {
    db.close();
  }
}
// #endregion transaction

export type Row = { group: string; score: number | null };
// #region grouping
export function groupMeans(rows: readonly Row[]) {
  const groups = new Map<
    string,
    { rows: number; count: number; sum: number }
  >();
  for (const row of rows) {
    const g = groups.get(row.group) ?? { rows: 0, count: 0, sum: 0 };
    g.rows += 1;
    if (row.score !== null) {
      if (!Number.isFinite(row.score))
        throw new RangeError("score must be finite");
      g.count += 1;
      g.sum += row.score;
    }
    groups.set(row.group, g);
  }
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([group, g]) => ({
      group,
      rows: g.rows,
      count: g.count,
      mean: g.count === 0 ? null : g.sum / g.count,
    }));
}
// #endregion grouping

// Dense, contiguous row-major storage only; scalar shape [] contains one value.
export function tensorBytes(
  shape: readonly number[],
  bytesPerElement = 4,
): number {
  if (
    !Number.isSafeInteger(bytesPerElement) ||
    bytesPerElement < 1 ||
    shape.some((d) => !Number.isSafeInteger(d) || d < 0)
  ) {
    throw new RangeError("invalid shape or element size");
  }
  const bytes = shape.reduce((n, d) => n * d, 1) * bytesPerElement;
  if (!Number.isSafeInteger(bytes))
    throw new RangeError("size exceeds safe integer range");
  return bytes;
}

// #region logits
export function lastLogits(
  data: readonly number[],
  shape: readonly number[],
): number[][] {
  if (
    shape.length !== 3 ||
    shape.some((d) => !Number.isSafeInteger(d) || d < 1)
  ) {
    throw new RangeError("expected positive [batch, sequence, vocabulary]");
  }
  const [batch, sequence, vocabulary] = shape as [number, number, number];
  if (
    data.length !== tensorBytes(shape, 1) ||
    data.some((x) => !Number.isFinite(x))
  ) {
    throw new RangeError("data does not match shape");
  }
  return Array.from({ length: batch }, (_, b) => {
    const start = (b * sequence + sequence - 1) * vocabulary;
    return data.slice(start, start + vocabulary);
  });
}
// #endregion logits

// Synthetic y = 2x + 1, no noise: this is arithmetic, not a model benchmark.
export const trainingX = [-1, 0, 1, 2];
export const trainingY = [-1, 1, 3, 5];

// #region gradient
export function lossGradient(w: number, b: number) {
  const errors = trainingX.map((x, i) => w * x + b - trainingY[i]);
  const n = errors.length;
  return {
    loss: errors.reduce((s, e) => s + e * e, 0) / n,
    dw: (2 * errors.reduce((s, e, i) => s + e * trainingX[i], 0)) / n,
    db: (2 * errors.reduce((s, e) => s + e, 0)) / n,
  };
}

export function train(steps = 100, rate = 0.1) {
  if (
    !Number.isSafeInteger(steps) ||
    steps < 0 ||
    !Number.isFinite(rate) ||
    rate <= 0
  ) {
    throw new RangeError("invalid training controls");
  }
  let w = 0;
  let b = 0;
  for (let step = 0; step < steps; step += 1) {
    const { dw, db } = lossGradient(w, b);
    w -= rate * dw;
    b -= rate * db;
    if (!Number.isFinite(lossGradient(w, b).loss))
      throw new RangeError("training diverged");
  }
  return { w, b, loss: lossGradient(w, b).loss };
}
// #endregion gradient

export async function demo(): Promise<void> {
  // #region demo
  console.log("Synthetic fixtures; no network, GPU, or database server.");
  console.log(
    "job:",
    JSON.stringify(parseJob({ title: "  demo  ", limit: 3 })),
  );
  console.log(
    "ordered:",
    (await orderedLabels([2, 1], async (id) => `job-${id}`)).join(","),
  );
  console.log("commit:", JSON.stringify(databaseDemo("O'Reilly")));
  console.log("rollback:", JSON.stringify(databaseDemo("discard me", true)));
  for (const g of groupMeans([
    { group: "A", score: 2 },
    { group: "A", score: null },
    { group: "A", score: 4 },
    { group: "B", score: null },
  ])) {
    const mean = g.mean === null ? "missing" : g.mean;
    console.log(
      `group ${g.group}: rows=${g.rows} count=${g.count} mean=${mean}`,
    );
  }
  console.log(
    "last logits:",
    JSON.stringify(lastLogits([0, 1, 2, 3, 4, 5], [1, 2, 3])),
  );
  console.log("float32 bytes:", tensorBytes([2, 3, 4]));
  const fitted = train();
  const { w, b, loss } = fitted;
  console.log(
    `fit: w=${w.toFixed(4)}`,
    `b=${b.toFixed(4)}`,
    `loss=${loss.toFixed(8)}`,
  );
  // #endregion demo
}

if (import.meta.main) await demo();
