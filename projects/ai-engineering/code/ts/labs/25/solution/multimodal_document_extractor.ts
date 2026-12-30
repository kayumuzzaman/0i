/**
 * Lab 25 Solution: Multimodal Document Extractor
 *
 * Implements structured entity extraction from multimodal document representations
 * with confidence scoring, bounding box provenance, and review gating.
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
      if (/^\$?(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(val)) {
        val = parseFloat(val.replace(/[$,]/g, ""));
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
          `Field "${d.key}" confidence ${d.score.toFixed(2)} is below threshold ${confidenceThreshold}`,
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

  validateTotals(fields: Record<string, string | number>): boolean {
    const { subtotal, tax, total } = fields;
    // A figure that is missing or was not read as an amount cannot be checked, so it fails.
    if (
      typeof subtotal !== "number" ||
      typeof tax !== "number" ||
      typeof total !== "number"
    ) {
      return false;
    }

    return Math.abs(subtotal + tax - total) < 0.01;
  }
}
