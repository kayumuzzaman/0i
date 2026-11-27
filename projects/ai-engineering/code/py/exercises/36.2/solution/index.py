"""Exercise 36.2 Solution: Human Handoff Router."""

from __future__ import annotations

import re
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
        text = request.user_message.lower()

        if re.search(r"\b(outage|sev1|breach|data leak|security)\b", text, re.IGNORECASE):
            return HandoffRoutingResult(
                ticket_id=request.ticket_id,
                priority="URGENT",
                target_queue="INCIDENT_RESPONSE",
                reason="Detected critical security or outage indicator.",
            )

        if re.search(r"\b(refund|invoice|charge|billing|cancel subscription)\b", text, re.IGNORECASE):
            return HandoffRoutingResult(
                ticket_id=request.ticket_id,
                priority="MEDIUM",
                target_queue="BILLING_OPERATIONS",
                reason="Detected commercial or billing inquiry.",
            )

        if request.confidence_score < 0.5:
            return HandoffRoutingResult(
                ticket_id=request.ticket_id,
                priority="HIGH",
                target_queue="TIER_2_TECHNICAL",
                reason=f"Model confidence ({request.confidence_score:.2f}) is critically low.",
            )

        return HandoffRoutingResult(
            ticket_id=request.ticket_id,
            priority="NORMAL",
            target_queue="GENERAL_SUPPORT",
            reason="Standard assistance handoff.",
        )
