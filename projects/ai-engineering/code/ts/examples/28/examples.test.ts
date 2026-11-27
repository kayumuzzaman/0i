import { execSync } from "node:child_process";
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
    const output = execSync("npx tsx examples/28/inference_scheduler.ts", {
      cwd: path.resolve(__dirname, "../.."),
      encoding: "utf-8",
    });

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
      logs.some((l) => l.includes("active_requests=1, free_blocks=62/64")),
    ).toBe(true);
  });
});
