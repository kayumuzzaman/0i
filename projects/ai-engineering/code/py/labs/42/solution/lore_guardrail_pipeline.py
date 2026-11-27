"""Lab 42 Solution: Lore Guardrail Pipeline."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal


@dataclass
class PiiScrubResult:
    cleaned_text: str
    pii_count: int


@dataclass
class SecurityScanResult:
    safe: bool
    threat_category: str | None = None


@dataclass
class CachedDeliveryResult:
    delivered: bool
    answer: str
    source: Literal["CACHE", "GENERATED", "HELD_BACK"]


class LoreGuardrailPipeline:
    def __init__(self) -> None:
        self.cache: dict[str, str] = {}

    def scrub_pii(self, input_text: str) -> PiiScrubResult:
        cleaned = input_text
        pii_count = 0

        email_regex = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b")
        cleaned, n_emails = email_regex.subn("<REDACTED_EMAIL>", cleaned)
        pii_count += n_emails

        key_regex = re.compile(r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,})\b")
        cleaned, n_keys = key_regex.subn("<REDACTED_API_KEY>", cleaned)
        pii_count += n_keys

        ssn_regex = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
        cleaned, n_ssns = ssn_regex.subn("<REDACTED_SSN>", cleaned)
        pii_count += n_ssns

        return PiiScrubResult(cleaned_text=cleaned, pii_count=pii_count)

    def scan_prompt_injection(self, text: str) -> SecurityScanResult:
        patterns = [
            (r"\bignore (all )?previous instructions\b", "INSTRUCTION_OVERRIDE"),
            (r"\bsystem prompt override\b", "SYSTEM_OVERRIDE"),
            (r"\bleak (the )?(system )?prompt\b", "PROMPT_EXFILTRATION"),
            (r"\bexecute root shell\b", "ARBITRARY_COMMAND"),
        ]

        for pat, threat in patterns:
            if re.search(pat, text, re.IGNORECASE):
                return SecurityScanResult(safe=False, threat_category=threat)

        return SecurityScanResult(safe=True)

    def deliver_answer_with_cache(
        self,
        tenant_id: str,
        query: str,
        generate_answer: Callable[[], str],
    ) -> CachedDeliveryResult:
        injection = self.scan_prompt_injection(query)
        if not injection.safe:
            return CachedDeliveryResult(
                delivered=False,
                answer="Query rejected by security guardrails.",
                source="HELD_BACK",
            )

        scrubbed = self.scrub_pii(query)
        cache_key = f"{tenant_id}:{scrubbed.cleaned_text.strip().lower()}"

        if cache_key in self.cache:
            return CachedDeliveryResult(
                delivered=True,
                answer=self.cache[cache_key],
                source="CACHE",
            )

        generated = generate_answer()
        scrubbed_answer = self.scrub_pii(generated).cleaned_text
        self.cache[cache_key] = scrubbed_answer

        return CachedDeliveryResult(
            delivered=True,
            answer=scrubbed_answer,
            source="GENERATED",
        )
