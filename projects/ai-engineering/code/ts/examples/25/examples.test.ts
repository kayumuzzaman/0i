import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MultimodalDocumentProcessor } from "./multimodal_extraction.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Chapter 25 Examples: Multimodal Extraction & Vision", () => {
  it("calculates vision tokens and processes document with provenance", () => {
    const processor = new MultimodalDocumentProcessor();
    const logs = processor.processDocument(
      "sample_invoice_2026.png",
      1024,
      1024,
    );

    expect(logs.some((l) => l.includes("Vision Token Cost: 765 tokens"))).toBe(
      true,
    );
    expect(logs.some((l) => l.includes("invoice_id"))).toBe(true);
    expect(logs.some((l) => l.includes("C2PAValidator"))).toBe(true);

    const expectedTxt = fs.readFileSync(
      path.join(__dirname, "multimodal_extraction.txt"),
      "utf8",
    );
    expect(`${logs.join("\n")}\n`).toBe(expectedTxt);
  });
});
