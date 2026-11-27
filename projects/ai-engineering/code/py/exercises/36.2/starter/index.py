"""Exercise 36.2 Starter: Human Handoff Router."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Priority = Literal["URGENT", "HIGH", "MEDIUM", "NORMAL"]
TargetQueue = Literal[
    "INCIDENT_RESPONSE",
    "BILLING_OPERATIONS",
    "TIER_2_TECHNICAL",
    "GENERAL_SUPPORT",
]


@dataclass
class HandoffRequest:
    ticket_id: str
    user_message: str
    confidence_score: float


@dataclass
class HandoffRoutingResult:
    ticket_id: str
    priority: Priority
    target_queue: TargetQueue
    reason: str


class HumanHandoffRouter:
    def route(self, request: HandoffRequest) -> HandoffRoutingResult:
        # TODO: Route request based on outage/security keywords, billing inquiries, and low confidence thresholds
        return HandoffRoutingResult(
            ticket_id=request.ticket_id,
            priority="NORMAL",
            target_queue="GENERAL_SUPPORT",
            reason="Not implemented",
        )
