"""Lab 36 Solution: product handover, feedback-to-eval-set and A/B testing.

Feedback events are recorded into a store, labelled eval cases are derived from
observed outcomes (with a held-out split by user), and an A/B harness runs a
two-proportion z-test over real exposures/outcomes. No gold label is ever
placed in an eval input, and held-out users never enter the training split.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Literal


@dataclass
class RoiBreakdown:
    monthly_human_cost: float
    monthly_ai_cost: float
    monthly_savings: float
    roi_percentage: float
    payback_months: float


@dataclass
class DesignDoc:
    feature_name: str
    target_eval_score: float
    non_ai_baseline_score: float
    token_cost_per_query: float
    p95_latency_ms: float
    harms_identified: list[str]
    human_fallback_plan: str
    rollout_strategy: Literal["CANARY", "SHADOW", "FEATURE_FLAG"]


@dataclass
class DesignDocValidation:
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
class HandoffDecision:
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


class ProductHandoffPipeline:
    def calculate_roi(
        self,
        monthly_queries: int,
        human_handling_minutes: float,
        human_hourly_rate: float,
        avg_input_tokens: int,
        avg_output_tokens: int,
        input_price_per_m: float = 2.50,
        output_price_per_m: float = 10.00,
        fixed_overhead: float = 250.0,
        impl_cost: float = 15000.0,
    ) -> RoiBreakdown:
        human_hours = (monthly_queries * human_handling_minutes) / 60.0
        monthly_human_cost = human_hours * human_hourly_rate
        token_cost = (
            (monthly_queries * avg_input_tokens * input_price_per_m) / 1_000_000.0
            + (monthly_queries * avg_output_tokens * output_price_per_m) / 1_000_000.0
        )
        monthly_ai_cost = token_cost + fixed_overhead
        # Negative when the feature costs more than the work it replaces.
        monthly_savings = monthly_human_cost - monthly_ai_cost
        roi_percentage = (monthly_savings * 12.0 / impl_cost * 100.0) if impl_cost > 0 else 0.0
        payback_months = impl_cost / monthly_savings if monthly_savings > 0 else math.inf
        return RoiBreakdown(
            monthly_human_cost=monthly_human_cost,
            monthly_ai_cost=monthly_ai_cost,
            monthly_savings=monthly_savings,
            roi_percentage=roi_percentage,
            payback_months=payback_months,
        )

    def validate_design_doc(self, doc: DesignDoc) -> DesignDocValidation:
        missing: list[str] = []
        if not doc.feature_name.strip():
            missing.append("featureName")
        if doc.target_eval_score <= doc.non_ai_baseline_score:
            missing.append("targetEvalScore_must_exceed_nonAiBaseline")
        if doc.token_cost_per_query <= 0:
            missing.append("tokenCostPerQuery")
        if doc.p95_latency_ms <= 0 or doc.p95_latency_ms > 5000:
            missing.append("p95LatencyMs_under_5s")
        if not doc.harms_identified:
            missing.append("harmsIdentified")
        if not doc.human_fallback_plan.strip():
            missing.append("humanFallbackPlan")
        is_valid = not missing
        summary = (
            f"Design doc for '{doc.feature_name}' approved: target {doc.target_eval_score} "
            f"vs baseline {doc.non_ai_baseline_score}."
            if is_valid
            else f"Design doc rejected: {', '.join(missing)}"
        )
        return DesignDocValidation(is_valid=is_valid, missing_items=missing, summary=summary)

    def evaluate_handoff(
        self,
        session_id: str,
        user_id: str,
        message: str,
        confidence: float,
        draft_response: str,
        confidence_threshold: float = 0.75,
    ) -> HandoffDecision:
        if _HUMAN_REQUEST.search(message):
            return HandoffDecision(
                needs_handoff=True,
                envelope=HandoffEnvelope(
                    session_id=session_id,
                    user_id=user_id,
                    reason="EXPLICIT_USER_REQUEST",
                    transcript_summary=f'User requested human assistance: "{message}"',
                    confidence_score=confidence,
                    pending_draft=draft_response,
                    timestamp_ms=1700000000000,
                ),
            )
        if confidence < confidence_threshold:
            return HandoffDecision(
                needs_handoff=True,
                envelope=HandoffEnvelope(
                    session_id=session_id,
                    user_id=user_id,
                    reason="LOW_CONFIDENCE",
                    transcript_summary=(
                        f"Model confidence {confidence:.2f} below {confidence_threshold:.2f}."
                    ),
                    confidence_score=confidence,
                    pending_draft=draft_response,
                    timestamp_ms=1700000000000,
                ),
            )
        return HandoffDecision(needs_handoff=False)


# ---------------------------------------------------------------------------
# Feedback -> eval set
# ---------------------------------------------------------------------------


@dataclass
class FeedbackEvent:
    event_id: str
    user_id: str
    session_id: str
    variant: Literal["A", "B"]
    rating: int
    resolved: bool
    escalated: bool
    ticket: str  # what the user asked at first
    comment: str  # what the user said about the answer
    timestamp_ms: int


@dataclass
class EvalCase:
    case_id: str
    source_event_id: str
    user_id: str
    input: str
    expected_resolved: bool


@dataclass
class EvalSet:
    train: list[EvalCase]
    held_out: list[EvalCase]
    held_out_user_ids: list[str]


def _stable_bucket(user_id: str, salt: str = "") -> int:
    """FNV-1a (32-bit): stable across runs and well-distributed for sequential ids."""
    h = 2166136261
    for ch in f"{salt}:{user_id}":
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return h % 100


class FeedbackStore:
    def __init__(self) -> None:
        self._events: list[FeedbackEvent] = []

    def record(self, event: FeedbackEvent) -> None:
        if not 1 <= event.rating <= 5:
            raise ValueError("rating must be an integer from 1 to 5")
        if not event.comment.strip():
            raise ValueError("feedback needs a user comment")
        self._events.append(event)

    def get_events(self) -> list[FeedbackEvent]:
        return list(self._events)

    def build_eval_set(self, held_out_fraction: float = 0.2) -> EvalSet:
        held_out_user_ids = [
            user_id
            for user_id in dict.fromkeys(e.user_id for e in self._events)
            if _stable_bucket(user_id, "eval") < round(held_out_fraction * 100)
        ]
        held_out = set(held_out_user_ids)
        cases = [
            EvalCase(
                case_id=f"eval_{e.event_id}",
                source_event_id=e.event_id,
                user_id=e.user_id,
                input=e.ticket,
                expected_resolved=e.resolved and not e.escalated and e.rating >= 4,
            )
            for e in self._events
        ]
        return EvalSet(
            train=[c for c in cases if c.user_id not in held_out],
            held_out=[c for c in cases if c.user_id in held_out],
            held_out_user_ids=held_out_user_ids,
        )


# ---------------------------------------------------------------------------
# A/B harness
# ---------------------------------------------------------------------------


@dataclass
class VariantStats:
    variant: Literal["A", "B"]
    exposures: int
    successes: int
    rate: float


@dataclass
class ABResult:
    stats: tuple[VariantStats, VariantStats]
    z_score: float
    p_value: float
    significant: bool
    winner: Literal["A", "B"] | None


class ABHarness:
    def __init__(self) -> None:
        self._exposures: dict[str, int] = {"A": 0, "B": 0}
        self._successes: dict[str, int] = {"A": 0, "B": 0}
        self._assigned: dict[str, Literal["A", "B"]] = {}

    def assign(self, user_id: str) -> Literal["A", "B"]:
        if user_id in self._assigned:
            return self._assigned[user_id]
        variant: Literal["A", "B"] = "A" if _stable_bucket(user_id, "ab") % 2 == 0 else "B"
        self._assigned[user_id] = variant
        return variant

    def record_exposure(self, variant: Literal["A", "B"]) -> None:
        self._exposures[variant] += 1

    def record_success(self, variant: Literal["A", "B"]) -> None:
        self._successes[variant] += 1

    def analyze(self, min_samples: int = 30, alpha: float = 0.05) -> ABResult:
        def stat(v: Literal["A", "B"]) -> VariantStats:
            return VariantStats(
                variant=v,
                exposures=self._exposures[v],
                successes=self._successes[v],
                rate=self._successes[v] / self._exposures[v] if self._exposures[v] else 0.0,
            )

        a, b = stat("A"), stat("B")
        stats: tuple[VariantStats, VariantStats] = (a, b)
        ready = a.exposures >= min_samples and b.exposures >= min_samples
        pooled = (
            (a.successes + b.successes) / (a.exposures + b.exposures)
            if a.exposures + b.exposures > 0
            else 0.0
        )
        se = math.sqrt(
            pooled
            * (1 - pooled)
            * (1 / max(1, a.exposures) + 1 / max(1, b.exposures))
        )
        z_score = (b.rate - a.rate) / se if se > 0 else 0.0
        p_value = 2 * (1 - 0.5 * (1 + math.erf(abs(z_score) / math.sqrt(2))))
        critical = 1.96 if alpha == 0.05 else 2.576 if alpha == 0.01 else 1.96
        significant = ready and abs(z_score) > critical
        winner: Literal["A", "B"] | None = (
            "B" if z_score > 0 else "A"
        ) if significant else None
        return ABResult(
            stats=stats,
            z_score=z_score,
            p_value=p_value,
            significant=significant,
            winner=winner,
        )
