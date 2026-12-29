"""Exercise 24.3: Agent Commerce Payment Tool (ACP / x402) (Stretch)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Status = Literal["completed", "consent_required", "budget_exceeded", "invalid_amount"]


@dataclass
class PaymentParams:
    amount_cents: int
    recipient: str
    consent_token: str | None = None


@dataclass
class PaymentResult:
    status: Status
    transaction_id: str | None = None
    challenge: str | None = None
    error: str | None = None


class AgentPaymentTool:
    def __init__(self, max_unattended_spend_cents: int = 500, daily_budget_cents: int = 5000) -> None:
        self.max_unattended_spend_cents = max_unattended_spend_cents
        self.daily_budget_cents = daily_budget_cents
        self.total_spent_cents = 0

    @staticmethod
    def challenge_for(recipient: str, amount_cents: int, nonce: str) -> str:
        """The public challenge for one payment. Given: the tests read this format."""
        return f"challenge_{recipient}_{amount_cents}_{nonce}"

    def issue_consent_token(self, challenge: str) -> str:
        """The approval channel calls this after a person says yes; the agent never does."""
        # TODO: an HMAC of the challenge with a secret that only this tool holds
        return ""

    def pay(self, params: PaymentParams) -> PaymentResult:
        # TODO: implement unattended limit, consent challenge, and budget tracking
        return PaymentResult(status="budget_exceeded")
