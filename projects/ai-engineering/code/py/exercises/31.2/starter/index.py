"""Exercise 31.2 Starter: 7-Stage Root-Cause Diagnostic Classifier."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class SpanRecord:
    span_id: str
    name: str
    status: str
    attributes: dict[str, Any] = field(default_factory=dict[str, Any])


@dataclass
class DiagnosticReport:
    stage: str
    culprit_span_id: str | None
    error_message: str


def classify_root_cause(spans: list[SpanRecord]) -> DiagnosticReport:
    # TODO: Classify failure stage from trace spans.
    # Check the stages in pipeline order (2 first, 7 last) over every span: blame the earliest.
    return DiagnosticReport(
        stage="HEALTHY",
        culprit_span_id=None,
        error_message="",
    )
