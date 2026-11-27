"""Exercise 32.2 Starter: Quarantined Dual-LLM Extractor with Schema Validation."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class ExtractedLead:
    sender_email: str
    topic: str
    requested_action: str
    is_adversarial: bool


def quarantined_lead_extractor(raw_content: str) -> ExtractedLead:
    # TODO: Implement quarantined extraction
    return ExtractedLead(
        sender_email="",
        topic="general_inquiry",
        requested_action="create_crm_lead",
        is_adversarial=False,
    )
