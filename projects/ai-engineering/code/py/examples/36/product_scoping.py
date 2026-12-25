"""Chapter 36 Example: Building AI Products & Human Handover.

Demonstrates ROI economics calculation, design doc validation, and confidence-gated human handover.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Literal


@dataclass
class RoiEstimate:
    monthly_human_cost: float
    monthly_ai_cost: float
    monthly_savings: float
    roi_percentage: float
    payback_months: float


@dataclass
class DesignDocInput:
    feature_name: str
    target_eval_score: float
    non_ai_baseline_score: float
    token_cost_per_query: float
    p95_latency_ms: float
    harms_identified: list[str]
    human_fallback_plan: str
    rollout_strategy: Literal["CANARY", "SHADOW", "FEATURE_FLAG"]


@dataclass
class DesignDocValidationResult:
    is_valid: bool
    missing_items: list[str]
    summary: str


@dataclass
class HandoffEnvelope:
    session_id: str
    user_id: str
    reason: Literal["LOW_CONFIDENCE", "EXPLICIT_USER_REQUEST", "CRITICAL_ACTION_REQUIRED"]
    transcript_summary: str
    confidence_score: float
    pending_draft: str | None
    timestamp_ms: int


@dataclass
class TurnHandoffResult:
    needs_handoff: bool
    envelope: HandoffEnvelope | None = None


# A request for a person is a phrase. A bare "agent" also matches "user agent".
# "need an operator" is left out: it may be a Kubernetes one.
_PERSON = (
    r"(?:(?:a|an|the|your) )?(?:(?:real|live|actual|human) )?"
    r"(?:human|person|agent|representative|operator|someone|somebody)\b"
)
_HUMAN_REQUEST = re.compile(
    "|".join(
        (
            rf"\b(?:talk|speak|chat)(?:ing)? (?:to|with) {_PERSON}",
            rf"\b(?:transfer|connect|escalate|put) me (?:to|with|through to) {_PERSON}",
            r"\bget me (?:a|an) (?:(?:real|live|actual) )?(?:human|person|agent|representative|operator)\b",
            r"\b(?:want|need) (?:a |an )?(?:(?:real|live|actual) )?(?:human|person|representative)\b",
            r"\b(?:real|live|actual) (?:person|human)\b|\b(?:human|live) agent\b",
            r"^\W*(?:human|agent|representative|operator)(?:,? please)?\W*$",
        )
    ),
    re.IGNORECASE,
)


class ProductScopingSuite:
    def calculate_economics(
        self,
        monthly_queries: int,
        human_handling_minutes: float,
        human_hourly_rate: float,
        avg_input_tokens: int,
        avg_output_tokens: int,
        input_price_per_million: float = 2.50,
        output_price_per_million: float = 10.00,
        implementation_cost: float = 15000.0,
    ) -> RoiEstimate:
        human_hours = (monthly_queries * human_handling_minutes) / 60.0
        monthly_human_cost = human_hours * human_hourly_rate

        token_cost = (
            (monthly_queries * avg_input_tokens * input_price_per_million) / 1_000_000.0
            + (monthly_queries * avg_output_tokens * output_price_per_million) / 1_000_000.0
        )
        monthly_ai_cost = token_cost + 250.0

        # Negative when the feature costs more than the work it replaces.
        monthly_savings = monthly_human_cost - monthly_ai_cost
        annual_savings = monthly_savings * 12.0
        roi_percentage = (annual_savings / implementation_cost * 100.0) if implementation_cost > 0 else 0.0
        payback_months = (implementation_cost / monthly_savings) if monthly_savings > 0 else math.inf

        return RoiEstimate(
            monthly_human_cost=monthly_human_cost,
            monthly_ai_cost=monthly_ai_cost,
            monthly_savings=monthly_savings,
            roi_percentage=roi_percentage,
            payback_months=payback_months,
        )

    def validate_design_doc(self, doc: DesignDocInput) -> DesignDocValidationResult:
        missing: list[str] = []

        if not doc.feature_name or doc.feature_name.strip() == "":
            missing.append("featureName")
        if doc.target_eval_score <= doc.non_ai_baseline_score:
            missing.append("targetEvalScore_must_exceed_nonAiBaseline")
        if doc.token_cost_per_query <= 0:
            missing.append("tokenCostPerQuery")
        if doc.p95_latency_ms <= 0 or doc.p95_latency_ms > 5000:
            missing.append("p95LatencyMs_under_5s")
        if len(doc.harms_identified) == 0:
            missing.append("harmsIdentified")
        if not doc.human_fallback_plan or doc.human_fallback_plan.strip() == "":
            missing.append("humanFallbackPlan")

        is_valid = len(missing) == 0
        summary = (
            f"Design doc for '{doc.feature_name}' approved: "
            f"Target eval {doc.target_eval_score} vs baseline {doc.non_ai_baseline_score}."
            if is_valid
            else f"Design doc rejected: Missing or invalid items: {', '.join(missing)}"
        )

        return DesignDocValidationResult(is_valid=is_valid, missing_items=missing, summary=summary)

    def evaluate_turn_handoff(
        self,
        session_id: str,
        user_id: str,
        user_message: str,
        model_confidence: float,
        draft_response: str,
        confidence_threshold: float = 0.75,
    ) -> TurnHandoffResult:
        is_explicit_request = bool(
            _HUMAN_REQUEST.search(user_message)
        )

        if is_explicit_request:
            return TurnHandoffResult(
                needs_handoff=True,
                envelope=HandoffEnvelope(
                    session_id=session_id,
                    user_id=user_id,
                    reason="EXPLICIT_USER_REQUEST",
                    transcript_summary=f'User explicitly requested human assistance: "{user_message}"',
                    confidence_score=model_confidence,
                    pending_draft=draft_response,
                    timestamp_ms=1700000000000,
                ),
            )

        if model_confidence < confidence_threshold:
            return TurnHandoffResult(
                needs_handoff=True,
                envelope=HandoffEnvelope(
                    session_id=session_id,
                    user_id=user_id,
                    reason="LOW_CONFIDENCE",
                    transcript_summary=f"Model confidence ({model_confidence:.2f}) below threshold ({confidence_threshold:.2f}).",
                    confidence_score=model_confidence,
                    pending_draft=draft_response,
                    timestamp_ms=1700000000000,
                ),
            )

        return TurnHandoffResult(needs_handoff=False)


def run_demo() -> str:
    suite = ProductScopingSuite()
    lines: list[str] = []
    lines.append("=== Chapter 36: Building AI Products & Human Handover ===")

    # 1. ROI & Economics
    eco = suite.calculate_economics(10000, 12, 45, 1200, 350)
    lines.append("[1] AI Feature Economics & ROI Projection:")
    lines.append("    Monthly Workload: 10,000 queries")
    lines.append(f"    Manual Human Handling Cost: ${eco.monthly_human_cost:.2f}/mo")
    lines.append(f"    Automated AI Operation Cost: ${eco.monthly_ai_cost:.2f}/mo")
    lines.append(f"    Net Monthly Savings: ${eco.monthly_savings:.2f}/mo")
    lines.append(f"    Annualized ROI: {eco.roi_percentage:.0f}% (Payback Period: {eco.payback_months:.1f} months)")
    lines.append("")

    # 2. Design Doc Validation
    doc = DesignDocInput(
        feature_name="Lore Outage Runbook Copilot",
        target_eval_score=0.92,
        non_ai_baseline_score=0.68,
        token_cost_per_query=0.0065,
        p95_latency_ms=1850,
        harms_identified=[
            "Stale runbook instructions leading to prolonged outage",
            "Hallucinated port numbers causing network connection errors",
        ],
        human_fallback_plan="Automatic handoff to on-call Slack channel #incident-response with context summary.",
        rollout_strategy="CANARY",
    )
    val_result = suite.validate_design_doc(doc)
    lines.append("[2] AI Feature Design Doc Review:")
    lines.append(f"    Feature Name: '{doc.feature_name}'")
    lines.append(f"    Validation Status: {'SPEC_APPROVED' if val_result.is_valid else 'SPEC_REJECTED'}")
    lines.append(f"    Summary: {val_result.summary}")
    lines.append("")

    # 3. Confidence-Gated Human Handover
    handoff_case = suite.evaluate_turn_handoff(
        "sess_49201",
        "usr_sre_88",
        "Can you patch the live BGP route table directly right now?",
        0.54,
        "I can execute bgp_route_update tool if you confirm.",
        0.75,
    )
    lines.append("[3] Confidence-Gated Human Handover Protocol:")
    if handoff_case.needs_handoff and handoff_case.envelope:
        lines.append("    Handover Status: TRIGGERED")
        lines.append(f"    Reason: {handoff_case.envelope.reason}")
        lines.append(f"    Confidence Score: {handoff_case.envelope.confidence_score:.2f} (Threshold: 0.75)")
        lines.append(f"    Handoff Summary: {handoff_case.envelope.transcript_summary}")
        lines.append("    Transferred To: Human Operator Dispatch Queue")
    lines.append("")
    lines.append("Status: Product economics verified, design doc passed, and handover protocol active.")

    return "\n".join(lines)


if __name__ == "__main__":
    print(run_demo())
