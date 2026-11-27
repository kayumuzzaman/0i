"""Chapter 25 snippet: post-process canned VLM detections offline.

No API key, model or image is used. Run it with
`uv run python snippets/25/multimodal_document_extractor.py`.
"""

from __future__ import annotations

import re
from typing import TypedDict


class BoundingBox(TypedDict):
    ymin: int
    xmin: int
    ymax: int
    xmax: int


class RawVlmDetection(TypedDict):
    key: str
    rawValue: str
    score: float
    bbox: list[int]


class ExtractedDocument(TypedDict):
    fields: dict[str, str | float]
    confidences: dict[str, float]
    provenance: dict[str, BoundingBox]
    needsReview: bool
    reviewReasons: list[str]


# region extractor
class MultimodalDocumentExtractor:
    def extract(
        self, detections: list[RawVlmDetection], confidence_threshold: float = 0.8
    ) -> ExtractedDocument:
        fields: dict[str, str | float] = {}
        confidences: dict[str, float] = {}
        provenance: dict[str, BoundingBox] = {}
        review_reasons: list[str] = []

        for d in detections:
            raw = d["rawValue"].strip()
            val: str | float = float(raw.replace("$", "")) if re.match(r"^\$?\d+(\.\d{1,2})?$", raw) else raw
            key = d["key"]
            fields[key] = val
            confidences[key] = d["score"]
            provenance[key] = {"ymin": d["bbox"][0], "xmin": d["bbox"][1], "ymax": d["bbox"][2], "xmax": d["bbox"][3]}
            if d["score"] < confidence_threshold:
                review_reasons.append(f'Field "{key}" confidence below threshold')

        return {"fields": fields, "confidences": confidences, "provenance": provenance, "needsReview": len(review_reasons) > 0, "reviewReasons": review_reasons}
# endregion extractor


def main() -> None:
    detections: list[RawVlmDetection] = [
        {"key": "vendor", "rawValue": "Apex AI Cloud", "score": 0.99, "bbox": [50, 100, 80, 400]},
        {"key": "subtotal", "rawValue": "$100.00", "score": 0.92, "bbox": [400, 600, 430, 800]},
        {"key": "tax", "rawValue": "$8.50", "score": 0.74, "bbox": [440, 600, 470, 800]},
        {"key": "total", "rawValue": "$108.50", "score": 0.95, "bbox": [480, 600, 510, 800]},
    ]
    doc = MultimodalDocumentExtractor().extract(detections)
    print(doc)


if __name__ == "__main__":
    main()
