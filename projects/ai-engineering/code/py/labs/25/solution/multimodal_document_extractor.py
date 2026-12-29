"""Lab 25 Solution: Multimodal Document Extractor."""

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
            val: str | float = raw
            if re.match(r"^\$?(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$", raw):
                val = float(re.sub(r"[$,]", "", raw))

            key = d["key"]
            fields[key] = val
            confidences[key] = d["score"]
            provenance[key] = {
                "ymin": d["bbox"][0],
                "xmin": d["bbox"][1],
                "ymax": d["bbox"][2],
                "xmax": d["bbox"][3],
            }

            if d["score"] < confidence_threshold:
                review_reasons.append(
                    f'Field "{key}" confidence {d["score"]:.2f} is below threshold {confidence_threshold}'
                )

        return {
            "fields": fields,
            "confidences": confidences,
            "provenance": provenance,
            "needsReview": len(review_reasons) > 0,
            "reviewReasons": review_reasons,
        }

    def validate_totals(self, fields: dict[str, str | float]) -> bool:
        subtotal = fields.get("subtotal")
        tax = fields.get("tax")
        total = fields.get("total")
        # A figure that is missing or was not read as an amount cannot be checked, so it fails.
        if (
            not isinstance(subtotal, (int, float))
            or not isinstance(tax, (int, float))
            or not isinstance(total, (int, float))
        ):
            return False

        return abs(subtotal + tax - total) < 0.01
