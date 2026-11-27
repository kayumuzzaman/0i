import { describe, expect, it } from "vitest";
import {
  MultimodalDocumentExtractor,
  type RawVlmDetection,
} from "./multimodal_document_extractor.ts";

const detections: RawVlmDetection[] = [
  {
    key: "vendor",
    rawValue: "Apex AI Cloud",
    score: 0.99,
    bbox: [50, 100, 80, 400],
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

describe("Chapter 25 snippet: multimodal document extractor", () => {
  it("parses numeric and currency fields without a model", () => {
    const doc = new MultimodalDocumentExtractor().extract(detections);
    expect(doc.fields.vendor).toBe("Apex AI Cloud");
    expect(doc.fields.subtotal).toBe(100);
    expect(doc.fields.total).toBe(108.5);
  });

  it("flags low-confidence fields and keeps bounding-box provenance", () => {
    const doc = new MultimodalDocumentExtractor().extract(detections, 0.8);
    expect(doc.needsReview).toBe(true);
    expect(doc.reviewReasons.some((reason) => reason.includes("tax"))).toBe(
      true,
    );
    expect(doc.provenance.tax).toEqual({
      ymin: 440,
      xmin: 600,
      ymax: 470,
      xmax: 800,
    });
  });

  it("accepts a higher threshold without flagging anything", () => {
    const doc = new MultimodalDocumentExtractor().extract(detections, 0.5);
    expect(doc.needsReview).toBe(false);
    expect(doc.reviewReasons).toEqual([]);
  });
});
