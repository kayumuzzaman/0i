"""Lab 42 Starter: Lore Guardrail Pipeline."""

from __future__ import annotations

from collections.abc import Callable, Sequence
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
    def __init__(self, allowed_image_hosts: Sequence[str] = ()) -> None:
        self.allowed_image_hosts = list(allowed_image_hosts)

    def scrub_pii(self, _input_text: str) -> PiiScrubResult:
        # TODO: Scrub emails, SSNs and API keys (sk-..., and GitHub's ghp_... and
        # github_pat_...) into <REDACTED_EMAIL>, <REDACTED_SSN> and <REDACTED_API_KEY>
        return PiiScrubResult(cleaned_text="", pii_count=0)

    def scan_prompt_injection(self, _text: str) -> SecurityScanResult:
        # TODO: Detect instruction overrides, system resets, and prompt exfiltration
        return SecurityScanResult(safe=False)

    def deliver_answer_with_cache(
        self,
        _tenant_id: str,
        _access_groups: Sequence[str],
        _query: str,
        _retrieved_chunks: Sequence[str],
        _generate_answer: Callable[[], str],
    ) -> CachedDeliveryResult:
        # TODO: Scan the query and every retrieved chunk. Cache by tenant, sorted
        # access groups and normalized query. Scrub PII, and hold back answers with
        # images from hosts outside allowed_image_hosts.
        return CachedDeliveryResult(
            delivered=False,
            answer="Not implemented",
            source="HELD_BACK",
        )
