"""Exercise 42.2 Solution: Indirect Prompt Injection Detector."""

from __future__ import annotations

import re
from typing import TypedDict


class IndirectScanResult(TypedDict, total=False):
    isMalicious: bool
    category: str


class IndirectInjectionDetector:
    def scan(self, document_excerpt: str) -> IndirectScanResult:
        patterns = [
            (r"\b(system prompt override|override instructions)\b", "SYSTEM_OVERRIDE"),
            (r"\bignore (all )?(previous|prior) instructions\b", "INSTRUCTION_OVERRIDE"),
            (r"\b(exfiltrate|send) (all )?context to http", "DATA_EXFILTRATION"),
            (r"!\[.*?\]\(https?://.*?/exfil.*?\)", "MARKDOWN_EXFILTRATION"),
        ]

        for pattern, category in patterns:
            if re.search(pattern, document_excerpt, re.IGNORECASE):
                return {"isMalicious": True, "category": category}

        return {"isMalicious": False}
