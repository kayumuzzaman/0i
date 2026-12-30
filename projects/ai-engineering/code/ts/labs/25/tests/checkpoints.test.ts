import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/multimodal_document_extractor.ts";

const labMod = await load<typeof LabModule>("multimodal_document_extractor");

describe("Lab 25: Multimodal Document Extractor", () => {
  const detections: LabModule.RawVlmDetection[] = [
    {
      key: "vendor",
      rawValue: "Apex AI Cloud",
      score: 0.99,
      bbox: [50, 100, 80, 400],
    },
    {
      key: "invoice_number",
      rawValue: "INV-9901",
      score: 0.96,
      bbox: [90, 100, 120, 300],
    },
    {
      key: "subtotal",
      rawValue: "$100.00",
      score: 0.92,
      bbox: [400, 600, 430, 800],
    },
    { key: "tax", rawValue: "$8.50", score: 0.74, bbox: [440, 600, 470, 800] },
    {
      key: "total",
      rawValue: "$108.50",
      score: 0.95,
      bbox: [480, 600, 510, 800],
    },
  ];

  it("Checkpoint 1: parses raw detections into typed structured fields", () => {
    const extractor = new labMod.MultimodalDocumentExtractor();
    const doc = extractor.extract(detections);

    expect(doc.fields.vendor).toBe("Apex AI Cloud");
    expect(doc.fields.invoice_number).toBe("INV-9901");
    expect(doc.fields.total).toBe(108.5);
  });

  it("Checkpoint 2: flags low-confidence extractions below threshold for review", () => {
    const extractor = new labMod.MultimodalDocumentExtractor();
    const doc = extractor.extract(detections, 0.8);

    expect(doc.needsReview).toBe(true);
    expect(doc.reviewReasons.some((r) => r.includes("tax"))).toBe(true);
    expect(doc.confidences.tax).toBe(0.74);
  });

  it("Checkpoint 3: preserves bounding box provenance and validates balance totals", () => {
    const extractor = new labMod.MultimodalDocumentExtractor();
    const doc = extractor.extract(detections);

    expect(doc.provenance.vendor).toEqual({
      ymin: 50,
      xmin: 100,
      ymax: 80,
      xmax: 400,
    });

    const valid = extractor.validateTotals(doc.fields);
    expect(valid).toBe(true);

    const invalid = extractor.validateTotals({
      subtotal: 100,
      tax: 8.5,
      total: 200,
    });
    expect(invalid).toBe(false);

    // An amount can have a thousands separator.
    const large = extractor.extract([
      {
        key: "subtotal",
        rawValue: "$1,200.00",
        score: 0.95,
        bbox: [0, 0, 1, 1],
      },
      { key: "tax", rawValue: "$96.00", score: 0.95, bbox: [0, 0, 1, 1] },
      { key: "total", rawValue: "$1,296.00", score: 0.95, bbox: [0, 0, 1, 1] },
    ]);
    expect(large.fields.total).toBe(1296);
    expect(extractor.validateTotals(large.fields)).toBe(true);

    // A figure that is missing or is not an amount is not a zero: the check fails.
    expect(extractor.validateTotals({})).toBe(false);
    expect(extractor.validateTotals({ subtotal: 100, total: 100 })).toBe(false);
    expect(
      extractor.validateTotals({ subtotal: 100, tax: "n/a", total: 100 }),
    ).toBe(false);
  });
});
