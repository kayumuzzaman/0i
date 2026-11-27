"""Tests for the Chapter 25 standalone snippet (offline, no key, no model)."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

_SPEC = importlib.util.spec_from_file_location(
    "chapter25_multimodal_document_extractor",
    Path(__file__).with_name("multimodal_document_extractor.py"),
)
assert _SPEC is not None and _SPEC.loader is not None
_MODULE = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MODULE)

DETECTIONS: list[dict[str, Any]] = [
    {"key": "vendor", "rawValue": "Apex AI Cloud", "score": 0.99, "bbox": [50, 100, 80, 400]},
    {"key": "subtotal", "rawValue": "$100.00", "score": 0.92, "bbox": [400, 600, 430, 800]},
    {"key": "tax", "rawValue": "$8.50", "score": 0.74, "bbox": [440, 600, 470, 800]},
    {"key": "total", "rawValue": "$108.50", "score": 0.95, "bbox": [480, 600, 510, 800]},
]


def test_parses_numeric_and_currency_fields() -> None:
    doc = _MODULE.MultimodalDocumentExtractor().extract(DETECTIONS)
    assert doc["fields"]["vendor"] == "Apex AI Cloud"
    assert doc["fields"]["subtotal"] == 100.0
    assert doc["fields"]["total"] == 108.5


def test_flags_low_confidence_and_keeps_provenance() -> None:
    doc = _MODULE.MultimodalDocumentExtractor().extract(DETECTIONS, 0.8)
    assert doc["needsReview"] is True
    assert any("tax" in reason for reason in doc["reviewReasons"])
    assert doc["provenance"]["tax"] == {
        "ymin": 440,
        "xmin": 600,
        "ymax": 470,
        "xmax": 800,
    }


def test_higher_threshold_clears_review() -> None:
    doc = _MODULE.MultimodalDocumentExtractor().extract(DETECTIONS, 0.5)
    assert doc["needsReview"] is False
    assert doc["reviewReasons"] == []
