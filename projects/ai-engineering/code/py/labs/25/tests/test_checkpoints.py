"""Lab 25 Checkpoint Tests (Python).

Mirrors code/ts/labs/25/tests/checkpoints.test.ts name for name and assertion for assertion.
"""

from __future__ import annotations

from bookrun.target import load

lab_mod = load("multimodal_document_extractor")


def test_checkpoint_1_parses_raw_detections_into_structured_fields() -> None:
    detections = [
        {"key": "vendor", "rawValue": "Apex AI Cloud", "score": 0.99, "bbox": [50, 100, 80, 400]},
        {"key": "invoice_number", "rawValue": "INV-9901", "score": 0.96, "bbox": [90, 100, 120, 300]},
        {"key": "subtotal", "rawValue": "$100.00", "score": 0.92, "bbox": [400, 600, 430, 800]},
        {"key": "tax", "rawValue": "$8.50", "score": 0.74, "bbox": [440, 600, 470, 800]},
        {"key": "total", "rawValue": "$108.50", "score": 0.95, "bbox": [480, 600, 510, 800]},
    ]

    extractor = lab_mod.MultimodalDocumentExtractor()
    doc = extractor.extract(detections)

    assert doc["fields"]["vendor"] == "Apex AI Cloud"
    assert doc["fields"]["invoice_number"] == "INV-9901"
    assert doc["fields"]["total"] == 108.5


def test_checkpoint_2_flags_low_confidence_extractions_for_review() -> None:
    detections = [
        {"key": "vendor", "rawValue": "Apex AI Cloud", "score": 0.99, "bbox": [50, 100, 80, 400]},
        {"key": "invoice_number", "rawValue": "INV-9901", "score": 0.96, "bbox": [90, 100, 120, 300]},
        {"key": "subtotal", "rawValue": "$100.00", "score": 0.92, "bbox": [400, 600, 430, 800]},
        {"key": "tax", "rawValue": "$8.50", "score": 0.74, "bbox": [440, 600, 470, 800]},
        {"key": "total", "rawValue": "$108.50", "score": 0.95, "bbox": [480, 600, 510, 800]},
    ]

    extractor = lab_mod.MultimodalDocumentExtractor()
    doc = extractor.extract(detections, 0.8)

    assert doc["needsReview"] is True
    assert any("tax" in r for r in doc["reviewReasons"])
    assert doc["confidences"]["tax"] == 0.74


def test_checkpoint_3_preserves_provenance_and_validates_totals() -> None:
    detections = [
        {"key": "vendor", "rawValue": "Apex AI Cloud", "score": 0.99, "bbox": [50, 100, 80, 400]},
        {"key": "invoice_number", "rawValue": "INV-9901", "score": 0.96, "bbox": [90, 100, 120, 300]},
        {"key": "subtotal", "rawValue": "$100.00", "score": 0.92, "bbox": [400, 600, 430, 800]},
        {"key": "tax", "rawValue": "$8.50", "score": 0.74, "bbox": [440, 600, 470, 800]},
        {"key": "total", "rawValue": "$108.50", "score": 0.95, "bbox": [480, 600, 510, 800]},
    ]

    extractor = lab_mod.MultimodalDocumentExtractor()
    doc = extractor.extract(detections)

    assert doc["provenance"]["vendor"] == {
        "ymin": 50,
        "xmin": 100,
        "ymax": 80,
        "xmax": 400,
    }

    assert extractor.validate_totals(doc["fields"]) is True
    assert extractor.validate_totals({"subtotal": 100, "tax": 8.5, "total": 200}) is False

    # An amount can have a thousands separator.
    large = extractor.extract(
        [
            {"key": "subtotal", "rawValue": "$1,200.00", "score": 0.95, "bbox": [0, 0, 1, 1]},
            {"key": "tax", "rawValue": "$96.00", "score": 0.95, "bbox": [0, 0, 1, 1]},
            {"key": "total", "rawValue": "$1,296.00", "score": 0.95, "bbox": [0, 0, 1, 1]},
        ]
    )
    assert large["fields"]["total"] == 1296
    assert extractor.validate_totals(large["fields"]) is True

    # A figure that is missing or is not an amount is not a zero: the check fails.
    assert extractor.validate_totals({}) is False
    assert extractor.validate_totals({"subtotal": 100, "total": 100}) is False
    assert extractor.validate_totals({"subtotal": 100, "tax": "n/a", "total": 100}) is False
