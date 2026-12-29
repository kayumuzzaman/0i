"""Tests for Exercise 24.3: agent commerce payment tool."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_payment_tool_auto_approved():
    tool = ex.AgentPaymentTool(max_unattended_spend_cents=500, daily_budget_cents=5000)
    res = tool.pay(ex.PaymentParams(amount_cents=250, recipient="api_inference_provider"))
    assert res.status == "completed"
    assert res.transaction_id is not None
    assert tool.total_spent_cents == 250


def test_payment_tool_consent_challenge():
    tool = ex.AgentPaymentTool(max_unattended_spend_cents=500, daily_budget_cents=5000, consent_secret="test-secret")
    res = tool.pay(ex.PaymentParams(amount_cents=1500, recipient="cloud_gpu_host"))
    assert res.status == "consent_required"
    assert res.challenge.startswith("challenge_cloud_gpu_host_1500_")
    assert tool.total_spent_cents == 0

    # The trusted approval channel issues the token out of band.
    token = tool.issue_consent_token(res.challenge)
    approved = tool.pay(ex.PaymentParams(amount_cents=1500, recipient="cloud_gpu_host", consent_token=token))
    assert approved.status == "completed"
    assert tool.total_spent_cents == 1500


def test_forged_and_replayed_consent_tokens_are_rejected():
    """Regression: a token derivable from public parameters must never approve a payment."""
    tool = ex.AgentPaymentTool(max_unattended_spend_cents=500, daily_budget_cents=5000, consent_secret="test-secret")
    challenge = tool.pay(ex.PaymentParams(amount_cents=1500, recipient="cloud_gpu_host")).challenge

    forged = f"consent_approved_{challenge}"
    res = tool.pay(ex.PaymentParams(amount_cents=1500, recipient="cloud_gpu_host", consent_token=forged))
    assert res.status == "consent_required"
    assert tool.total_spent_cents == 0

    # A leaked HMAC from one approval cannot be reused for a second payment.
    token = tool.issue_consent_token(challenge)
    first = tool.pay(ex.PaymentParams(amount_cents=1500, recipient="cloud_gpu_host", consent_token=token))
    second = tool.pay(ex.PaymentParams(amount_cents=1500, recipient="cloud_gpu_host", consent_token=token))
    assert first.status == "completed"
    assert second.status == "consent_required"
    assert tool.total_spent_cents == 1500


def test_payment_tool_budget_exceeded():
    tool = ex.AgentPaymentTool(max_unattended_spend_cents=500, daily_budget_cents=1000)
    tool.pay(ex.PaymentParams(amount_cents=400, recipient="service_a"))
    tool.pay(ex.PaymentParams(amount_cents=400, recipient="service_b"))

    over = tool.pay(ex.PaymentParams(amount_cents=300, recipient="service_c"))
    assert over.status == "budget_exceeded"
    assert "DailyBudgetExceeded" in (over.error or "")


def test_a_second_equal_payment_asks_again_and_takes_the_new_consent():
    tool = ex.AgentPaymentTool(max_unattended_spend_cents=500, daily_budget_cents=5000, consent_secret="test-secret")
    tokens: list[str] = []
    for n in (1, 2):
        asked = tool.pay(ex.PaymentParams(amount_cents=600, recipient="acme"))
        assert asked.status == "consent_required"
        tokens.append(tool.issue_consent_token(asked.challenge))
        paid = tool.pay(ex.PaymentParams(amount_cents=600, recipient="acme", consent_token=tokens[-1]))
        assert paid.status == "completed"
        assert tool.total_spent_cents == 600 * n
    assert tokens[0] != tokens[1]


def test_an_amount_that_is_not_a_positive_whole_number_is_refused():
    tool = ex.AgentPaymentTool(max_unattended_spend_cents=500, daily_budget_cents=5000)
    for amount in (-100_000, 0, 1.5, float("nan"), True):
        res = tool.pay(ex.PaymentParams(amount_cents=amount, recipient="acme"))
        assert res.status == "invalid_amount", amount
    assert tool.total_spent_cents == 0
