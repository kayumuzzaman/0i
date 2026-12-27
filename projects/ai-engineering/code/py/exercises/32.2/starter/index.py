"""Exercise 32.2 Starter: a quarantined extractor whose output cannot carry an instruction.

The email is untrusted. Every field you return must come from a fixed place (the From
header, validated) or from a closed list. The action is not the extractor's to choose.
"""

from __future__ import annotations

from dataclasses import dataclass

TOPICS = ("sales_quote", "bug_report", "general_inquiry")


@dataclass
class ExtractedLead:
    sender_email: str
    topic: str  # one of TOPICS
    requested_action: str  # always "create_crm_lead"
    is_adversarial: bool  # a signal for a human reviewer, never a control


def quarantined_lead_extractor(raw_email: str) -> ExtractedLead:
    # TODO 1: split the email at the first blank line into headers and body.
    # TODO 2: take the sender only from the From header; "unknown" if it is not a valid address.
    # TODO 3: pick the topic from TOPICS using the body; flag known injection markers.
    return ExtractedLead(
        sender_email="",
        topic="general_inquiry",
        requested_action="create_crm_lead",
        is_adversarial=False,
    )
