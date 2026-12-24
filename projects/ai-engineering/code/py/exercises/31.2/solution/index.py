"""Exercise 31.2 Solution: 7-Stage Root-Cause Diagnostic Classifier."""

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
    """Stages are checked in pipeline order: the earliest anomaly is blamed."""
    # Check Retrieval (Stage 2)
    for s in spans:
        if s.name.startswith("rag."):
            hits = s.attributes.get("hits", -1)
            if hits == 0 or s.status == "ERROR":
                return DiagnosticReport(
                    stage="STAGE_2_RETRIEVAL",
                    culprit_span_id=s.span_id,
                    error_message="Zero retrieval results returned",
                )

    # Check Context Overflow / Loops (Stage 3)
    total_tokens = sum(int(s.attributes.get("tokens", 0)) for s in spans)
    if total_tokens > 30_000:
        return DiagnosticReport(
            stage="STAGE_3_PROMPT_CONTEXT",
            culprit_span_id=None,
            error_message=f"Context tokens exceeded limit: {total_tokens}",
        )

    # Check Model Inference (Stage 4)
    for s in spans:
        if s.name.startswith("chat ") and s.status == "ERROR":
            return DiagnosticReport(
                stage="STAGE_4_MODEL_INFERENCE",
                culprit_span_id=s.span_id,
                error_message=str(s.attributes.get("error.type", "InferenceError")),
            )

    # Check Tool Execution (Stage 5)
    for s in spans:
        if s.name.startswith("execute_tool") and s.status == "ERROR":
            return DiagnosticReport(
                stage="STAGE_5_TOOL_EXECUTION",
                culprit_span_id=s.span_id,
                error_message=str(s.attributes.get("error.type", "ToolError")),
            )

    # Check Tool Output (Stage 6)
    for s in spans:
        if s.name.startswith("tool.parse") and s.status == "ERROR":
            return DiagnosticReport(
                stage="STAGE_6_TOOL_OUTPUT",
                culprit_span_id=s.span_id,
                error_message=str(s.attributes.get("error.type", "DeserializationError")),
            )

    # Check Guardrail (Stage 7)
    for s in spans:
        if s.name.startswith("guardrail.") and s.status == "ERROR":
            return DiagnosticReport(
                stage="STAGE_7_GUARDRAIL_EGRESS",
                culprit_span_id=s.span_id,
                error_message=str(s.attributes.get("error.type", "PolicyViolation")),
            )

    return DiagnosticReport(
        stage="HEALTHY",
        culprit_span_id=None,
        error_message="",
    )
