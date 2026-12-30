import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InferenceScheduler } from "./inference_scheduler.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Chapter 28 Examples: Serving & Inference Scheduler", () => {
  it("runs simulation and matches recorded txt output", () => {
    const recorded = fs.readFileSync(
      path.join(__dirname, "inference_scheduler.txt"),
      "utf-8",
    );
    const output = execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "examples/28/inference_scheduler.ts"],
      { cwd: path.resolve(__dirname, "../.."), encoding: "utf-8" },
    );
    expect(output.trim()).toBe(recorded.trim());
  });

  it("produces correct block allocation and metrics directly", () => {
    const scheduler = new InferenceScheduler(16, 64);
    const logs = scheduler.run();

    expect(logs.some((l) => l.includes("[InferenceEngine] Initialized"))).toBe(
      true,
    );
    expect(logs.some((l) => l.includes("Allocated 2 physical blocks"))).toBe(
      true,
    );
    expect(
      logs.some((l) => l.includes("Continuous batch decode iteration 1")),
    ).toBe(true);
    expect(
      logs.some((l) => l.includes("active_requests=1, free_blocks=61/64")),
    ).toBe(true);
  });

  it("reports one TPOT for one request, and counts every token", () => {
    const logs = new InferenceScheduler(16, 64).run();
    // req_002 is the only finished request, so the mean is its own TPOT.
    const step = logs.find((l) => l.includes("Decode output req_002"));
    const stats = logs.find((l) => l.includes("[Metrics]"));
    expect(step).toContain("[TPOT: 10.0ms]");
    expect(stats).toContain("mean_tpot=10.0ms");
    // Four tokens in 30 ms.
    expect(stats).toContain("throughput=133.3 tok/s");
  });
});

const root = path.resolve(__dirname, "../..");
for (const name of ["kv_cache", "quantise"]) {
  it(`${name} matches its recording and the Python track`, () => {
    const expected = fs.readFileSync(
      path.join(__dirname, `${name}.txt`),
      "utf8",
    );
    const output = execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", `examples/28/${name}.ts`],
      { cwd: root, encoding: "utf8", timeout: 20_000 },
    );
    expect(output).toBe(expected);
    expect(expected).toBe(
      fs.readFileSync(
        path.join(root, "../py/examples/28", `${name}.txt`),
        "utf8",
      ),
    );
  });
}

it("grouped scales beat one scale for the matrix at 4 bits", () => {
  const out = fs.readFileSync(path.join(__dirname, "quantise.txt"), "utf8");
  const err = (label: string) =>
    Number(
      out
        .split("\n")
        .find((l) => l.includes(label))!
        .trim()
        .split(/\s+/)
        .at(-1),
    );
  expect(err("int4, one scale per 32 weights")).toBeLessThan(
    err("int4, one scale for the matrix"),
  );
});
