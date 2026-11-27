import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DatasetDistillationPipeline } from "./dataset_distillation.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Chapter 27 Examples: Dataset Distillation & Fine-Tuning", () => {
  it("runs pipeline and matches recorded distillation output", () => {
    const pipeline = new DatasetDistillationPipeline();
    const logs = pipeline.runPipeline();

    expect(
      logs.some((l) =>
        l.includes(
          "[DatasetDistillation] Ingesting 1,000 raw conversational pairs",
        ),
      ),
    ).toBe(true);
    expect(
      logs.some((l) =>
        l.includes("[Curator] Filtered 42 low-quality/duplicate samples"),
      ),
    ).toBe(true);
    expect(logs.some((l) => l.includes("ChatML schema"))).toBe(true);
    expect(
      logs.some((l) => l.includes("model_distilled_1.5b.safetensors")),
    ).toBe(true);

    const expectedTxt = fs.readFileSync(
      path.join(__dirname, "dataset_distillation.txt"),
      "utf8",
    );
    expect(`${logs.join("\n")}\n`).toBe(expectedTxt);
  });
});
