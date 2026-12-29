"""Exercise 24.3 Solution: agent commerce payment tool (stretch).

Consent is granted out of band by a trusted approval channel: the token is an
HMAC over the challenge with a server-held secret. The agent sees the challenge
but never the secret, so it cannot mint its own consent.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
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
    def __init__(
        self,
        max_unattended_spend_cents: int = 500,
        daily_budget_cents: int = 5000,
        consent_secret: str | None = None,
    ) -> None:
        self.max_unattended_spend_cents = max_unattended_spend_cents
        self.daily_budget_cents = daily_budget_cents
        self.total_spent_cents = 0
        # Held by the approval service, never exposed to the calling agent.
        self.consent_secret = consent_secret or secrets.token_hex(32)
        # The open challenge of a payment that waits for consent, by recipient and amount.
        self._waiting: dict[tuple[str, int], str] = {}
        self._tx_counter = 1

    @staticmethod
    def challenge_for(recipient: str, amount_cents: int, nonce: str) -> str:
        """The nonce makes each challenge new: one consent pays once, and the next payment can still get its own."""
        return f"challenge_{recipient}_{amount_cents}_{nonce}"

    def _consent_token(self, challenge: str) -> str:
        mac = hmac.new(self.consent_secret.encode(), challenge.encode(), hashlib.sha256)
        return mac.hexdigest()

    def issue_consent_token(self, challenge: str) -> str:
        """Trusted out-of-band approval; call this from the user-facing channel."""
        return self._consent_token(challenge)

    def pay(self, params: PaymentParams) -> PaymentResult:
        # A negative amount would lower the total spent, and so raise the budget.
        if type(params.amount_cents) is not int or params.amount_cents <= 0:
            return PaymentResult(
                status="invalid_amount",
                error="InvalidAmount: The amount must be a positive whole number of cents.",
            )

        if self.total_spent_cents + params.amount_cents > self.daily_budget_cents:
            return PaymentResult(
                status="budget_exceeded",
                error=f"DailyBudgetExceeded: Transaction of {params.amount_cents}c exceeds remaining budget.",
            )

        if params.amount_cents > self.max_unattended_spend_cents:
            payment = (params.recipient, params.amount_cents)
            nonce = secrets.token_hex(8)
            challenge = self._waiting.setdefault(payment, self.challenge_for(*payment, nonce))
            expected = self._consent_token(challenge)
            supplied = params.consent_token or ""
            if not hmac.compare_digest(supplied.encode(), expected.encode()):
                return PaymentResult(
                    status="consent_required",
                    challenge=challenge,
                    error="UserConsentRequired: Amount exceeds unattended spending ceiling.",
                )
            del self._waiting[payment]  # used: the next payment gets a new challenge

        self.total_spent_cents += params.amount_cents
        tx_id = f"tx_{self._tx_counter}_{params.recipient}"
        self._tx_counter += 1

        return PaymentResult(status="completed", transaction_id=tx_id)
