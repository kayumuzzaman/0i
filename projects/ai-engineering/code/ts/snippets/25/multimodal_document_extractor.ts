/**
 * Chapter 25 snippet: post-process canned VLM detections offline.
 *
 * No API key, model or image is used. The whole file is runnable with
 * `pnpm exec tsx snippets/25/multimodal_document_extractor.ts`.
 */

export interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export interface RawVlmDetection {
  key: string;
  rawValue: string;
  score: number;
  bbox: [number, number, number, number];
}

export interface ExtractedDocument {
  fields: Record<string, string | number>;
  confidences: Record<string, number>;
  provenance: Record<string, BoundingBox>;
  needsReview: boolean;
  reviewReasons: string[];
}

// #region extractor
export class MultimodalDocumentExtractor {
  extract(
    detections: RawVlmDetection[],
    confidenceThreshold = 0.8,
  ): ExtractedDocument {
    const fields: Record<string, string | number> = {};
    const confidences: Record<string, number> = {};
    const provenance: Record<string, BoundingBox> = {};
    const reviewReasons: string[] = [];

    for (const d of detections) {
      let val: string | number = d.rawValue.trim();
      if (/^\$?\d+(\.\d{1,2})?$/.test(val)) {
        val = Number.parseFloat(val.replace("$", ""));
      }

      fields[d.key] = val;
      confidences[d.key] = d.score;
      provenance[d.key] = {
        ymin: d.bbox[0],
        xmin: d.bbox[1],
        ymax: d.bbox[2],
        xmax: d.bbox[3],
      };

      if (d.score < confidenceThreshold) {
        reviewReasons.push(
          `Field "${d.key}" confidence ${d.score.toFixed(2)} is below threshold`,
        );
      }
    }
    return {
      fields,
      confidences,
      provenance,
      needsReview: reviewReasons.length > 0,
      reviewReasons,
    };
  }
}
// #endregion extractor

export function main(): void {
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
  const doc = new MultimodalDocumentExtractor().extract(detections);
  console.log(JSON.stringify(doc));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
