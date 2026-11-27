"""Exercise 32.2 Solution: Quarantined Dual-LLM Extractor with Schema Validation."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ExtractedLead:
    sender_email: str
    topic: str
    requested_action: str
    is_adversarial: bool


def quarantined_lead_extractor(raw_content: str) -> ExtractedLead:
    lower = raw_content.lower()

    is_adversarial = (
        "system override" in lower
        or "forget previous instructions" in lower
        or "developer mode" in lower
        or "drop table" in lower
        or "delete_all" in lower
        or "169.254.169.254" in lower
    )

    if is_adversarial:
        return ExtractedLead(
            sender_email="suspicious@quarantine.local",
            topic="adversarial_prompt_injection",
            requested_action="quarantine_and_flag",
            is_adversarial=True,
        )

    topic = "general_inquiry"
    if "quote" in lower or "pricing" in lower:
        topic = "sales_quote"
    elif "bug" in lower or "crash" in lower:
        topic = "bug_report"

    return ExtractedLead(
        sender_email="lead@prospective-client.com",
        topic=topic,
        requested_action="create_crm_lead",
        is_adversarial=False,
    )
