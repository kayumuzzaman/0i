"""Exercise 42.1 Solution: PII Token Scrubber."""

from __future__ import annotations

import re


class PiiTokenScrubber:
    def scrub(self, text: str) -> str:
        out = text
        # Phone numbers
        out = re.sub(r"\(?\b\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b", "<REDACTED_PHONE>", out)
        # SSN
        out = re.sub(r"\b\d{3}-\d{2}-\d{4}\b", "<REDACTED_SSN>", out)
        return out
