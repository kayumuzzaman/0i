import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  databaseDemo,
  groupMeans,
  handleJob,
  lastLogits,
  lossGradient,
  orderedLabels,
  parseJob,
  tensorBytes,
  train,
} from "./primers.ts";

describe("offline Appendix D examples", () => {
  it("validates an unknown value before using it", () => {
    expect(parseJob({ title: "  demo  ", limit: 3 })).toEqual({
      title: "demo",
      limit: 3,
    });
    for (const value of [
      null,
      [],
      {},
      { title: " ", limit: 1 },
      { title: "demo", limit: true },
      { title: "demo", limit: 1.5 },
      { title: "demo", limit: 0 },
      { title: "demo", limit: 101 },
    ]) {
      expect(() => parseJob(value)).toThrow(TypeError);
    }
  });

  it("separates request validation from transport", () => {
    expect(handleJob("GET", {})).toEqual({
      status: 405,
      body: { error: "method not allowed" },
    });
    expect(handleJob("POST", {})).toMatchObject({ status: 400 });
    expect(handleJob("POST", { title: "demo", limit: 1 })).toEqual({
      status: 200,
      body: { title: "demo", limit: 1 },
    });
  });

  it("preserves input order across asynchronous results", async () => {
    expect(await orderedLabels([2, 1], async (id) => `job-${id}`)).toEqual([
      "job-2",
      "job-1",
    ]);
    await expect(
      orderedLabels([1], async () => {
        throw new Error("fixture failure");
      }),
    ).rejects.toThrow("fixture failure");
  });

  it("commits quoted data without treating it as SQL", () => {
    const title = "O'Reilly'); DROP TABLE jobs; --";
    expect(databaseDemo(title)).toEqual({ titles: [title], audits: 1 });
  });

  it("rolls back the first write when the second violates a foreign key", () => {
    expect(databaseDemo("discard me", true)).toEqual({ titles: [], audits: 0 });
  });

  it("counts missing observations without replacing them with zero", () => {
    expect(
      groupMeans([
        { group: "A", score: 2 },
        { group: "A", score: null },
        { group: "A", score: 4 },
        { group: "B", score: null },
      ]),
    ).toEqual([
      { group: "A", rows: 3, count: 2, mean: 3 },
      { group: "B", rows: 1, count: 0, mean: null },
    ]);
    expect(() => groupMeans([{ group: "A", score: Number.NaN }])).toThrow();
  });

  it("indexes the last sequence position separately for each batch", () => {
    expect(lastLogits([0, 1, 2, 3, 4, 5, 6, 7], [2, 2, 2])).toEqual([
      [2, 3],
      [6, 7],
    ]);
    expect(() => lastLogits([1, 2], [1, 2])).toThrow();
    expect(() => lastLogits([1, 2], [1, 2, 2])).toThrow();
  });

  it("distinguishes scalar, empty and dense tensor storage", () => {
    expect(tensorBytes([])).toBe(4);
    expect(tensorBytes([2, 0, 3])).toBe(0);
    expect(tensorBytes([2, 3, 4])).toBe(96);
    expect(() => tensorBytes([-1])).toThrow();
    expect(() => tensorBytes([Number.MAX_SAFE_INTEGER], 4)).toThrow();
  });

  it("computes a gradient and fits the authored linear fixture", () => {
    expect(lossGradient(0, 0)).toEqual({ loss: 9, dw: -7, db: -4 });
    const fit = train();
    expect(fit.w).toBeCloseTo(2, 4);
    expect(fit.b).toBeCloseTo(1, 4);
    expect(fit.loss).toBeLessThan(1e-8);
    expect(train(0)).toEqual({ w: 0, b: 0, loss: 9 });
    expect(() => train(-1)).toThrow();
  });

  it("matches its recording and the Python track", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const output = execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "examples/appendix-d/primers.ts"],
      { cwd: root, encoding: "utf8", timeout: 10_000 },
    );
    const expected = readFileSync(
      new URL("primers.txt", import.meta.url),
      "utf8",
    );
    expect(output).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/appendix-d/primers.txt", import.meta.url),
        "utf8",
      ),
    );
  });
});
