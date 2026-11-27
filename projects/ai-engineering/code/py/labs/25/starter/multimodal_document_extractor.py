"""Lab 25 Starter: Multimodal Document Extractor."""

from __future__ import annotations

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
    def __init__(self) -> None:
        pass

    def extract(
        self, _detections: list[RawVlmDetection], _confidence_threshold: float = 0.8
    ) -> ExtractedDocument:
        # TODO: Extract typed fields, track confidences and bounding boxes
        return {
            "fields": {},
            "confidences": {},
            "provenance": {},
            "needsReview": False,
            "reviewReasons": [],
        }

    def validate_totals(self, _fields: dict[str, str | float]) -> bool:
        # TODO: Verify subtotal + tax === total
        return False
