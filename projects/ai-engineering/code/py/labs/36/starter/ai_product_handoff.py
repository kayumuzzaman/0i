"""Lab 36 Starter: product handover, feedback-to-eval-set and A/B testing.

Complete the TODO sections to pass all checkpoints.
"""

from __future__ import annotations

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
        # TODO: compute human cost, AI token cost, savings, ROI and payback. Savings may be
        # negative; the payback is math.inf when there is nothing to save.
        raise NotImplementedError

    def validate_design_doc(self, doc: DesignDoc) -> DesignDocValidation:
        raise NotImplementedError

    def evaluate_handoff(
        self,
        session_id: str,
        user_id: str,
        message: str,
        confidence: float,
        draft_response: str,
        confidence_threshold: float = 0.75,
    ) -> HandoffDecision:
        raise NotImplementedError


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


class FeedbackStore:
    def record(self, event: FeedbackEvent) -> None:
        raise NotImplementedError

    def get_events(self) -> list[FeedbackEvent]:
        raise NotImplementedError

    def build_eval_set(self, held_out_fraction: float = 0.2) -> EvalSet:
        raise NotImplementedError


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
    def assign(self, user_id: str) -> Literal["A", "B"]:
        raise NotImplementedError

    def record_exposure(self, variant: Literal["A", "B"]) -> None:
        raise NotImplementedError

    def record_success(self, variant: Literal["A", "B"]) -> None:
        raise NotImplementedError

    def analyze(self, min_samples: int = 30, alpha: float = 0.05) -> ABResult:
        raise NotImplementedError
