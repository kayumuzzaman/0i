"""Lab 42 Starter: Lore Guardrail Pipeline."""

from __future__ import annotations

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
    def scrub_pii(self, _input_text: str) -> PiiScrubResult:
        # TODO: Scrub emails, API keys, and SSNs
        return PiiScrubResult(cleaned_text="", pii_count=0)

    def scan_prompt_injection(self, _text: str) -> SecurityScanResult:
        # TODO: Detect instruction overrides, system resets, and prompt exfiltration
        return SecurityScanResult(safe=False)

    def deliver_answer_with_cache(
        self,
        _tenant_id: str,
        _query: str,
        _generate_answer: Callable[[], str],
    ) -> CachedDeliveryResult:
        # TODO: Enforce injection checks, scrub PII, check cache, hold back unsafe answers
        return CachedDeliveryResult(
            delivered=False,
            answer="Not implemented",
            source="HELD_BACK",
        )
