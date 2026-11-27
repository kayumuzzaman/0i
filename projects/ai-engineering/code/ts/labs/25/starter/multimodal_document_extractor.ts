/**
 * Lab 25 Starter: Multimodal Document Extractor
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
    _detections: RawVlmDetection[],
    _confidenceThreshold = 0.8,
  ): ExtractedDocument {
    // TODO: Extract typed fields, track confidences and bounding boxes
    return {
      fields: {},
      confidences: {},
      provenance: {},
      needsReview: false,
      reviewReasons: [],
    };
  }

  validateTotals(_fields: Record<string, string | number>): boolean {
    // TODO: Verify subtotal + tax === total
    return false;
  }
}
