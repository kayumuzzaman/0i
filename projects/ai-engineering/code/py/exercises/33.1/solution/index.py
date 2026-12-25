"""Exercise 33.1 Solution: PII Masking Filter."""

from __future__ import annotations

import re


class PiiMasker:
    def mask(self, text: str) -> str:
        result = text
        # API Keys
        result = re.sub(
            r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b",
            "<REDACTED_API_KEY>",
            result,
        )
        # SSN
        result = re.sub(r"\b\d{3}-\d{2}-\d{4}\b", "<REDACTED_SSN>", result)
        # Phone
        result = re.sub(
            r"\b(?:\+?1[-. ]?)?\(?([0-9]{3})\)?[-. ]?([0-9]{3})[-. ]?([0-9]{4})\b",
            "<REDACTED_PHONE>",
            result,
        )
        # Email
        result = re.sub(
            r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b",
            "<REDACTED_EMAIL>",
            result,
        )
        return result
