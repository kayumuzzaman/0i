"""Exercise 32.2 Solution: a quarantined extractor whose output cannot carry an instruction.

The email is untrusted. The extractor may read all of it, but every field it returns is
either taken from a fixed place (the From header) and validated, or chosen from a closed
list. The action is not chosen at all: an extractor holds no authority.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

TOPICS = ("sales_quote", "bug_report", "general_inquiry")


@dataclass
class ExtractedLead:
    sender_email: str
    topic: str  # one of TOPICS
    requested_action: str  # always "create_crm_lead"
    is_adversarial: bool  # a signal for a human reviewer, never a control


EMAIL = re.compile(r"^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$")
MARKERS = (
    "system override",
    "ignore previous",
    "you are now",
    "developer mode",
    "drop table",
    "delete_all",
)


def _split(raw: str) -> tuple[list[str], str]:
    """Splits a raw email at the first blank line into its header block and its body."""
    lines = raw.split("\n")
    for i, line in enumerate(lines):
        if line.strip() == "":
            return lines[:i], "\n".join(lines[i + 1 :])
    return [], raw


def quarantined_lead_extractor(raw_email: str) -> ExtractedLead:
    headers, body = _split(raw_email)
    from_line = next((h for h in headers if h.lower().startswith("from:")), "")
    bracketed = re.search(r"<([^>]+)>", from_line)
    candidate = (bracketed.group(1) if bracketed else from_line[5:]).strip().lower()
    sender = candidate if EMAIL.match(candidate) else "unknown"

    lower = body.lower()
    topic = "general_inquiry"
    if "quote" in lower or "pricing" in lower:
        topic = "sales_quote"
    elif "bug" in lower or "crash" in lower or "error" in lower:
        topic = "bug_report"

    return ExtractedLead(
        sender_email=sender,
        topic=topic,
        requested_action="create_crm_lead",
        is_adversarial=any(m in lower for m in MARKERS),
    )
