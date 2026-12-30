"""Lab 42 Solution: Lore Guardrail Pipeline."""

from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlsplit

from shared.live import chat_text, live_provider

# An inline Markdown image with a plain https URL: ![alt](url "title")
INLINE_IMAGE = re.compile(r'!\[[^\[\]]*\]\((https://[^\s()<>\\]+)(?:\s+"[^"]*")?\)')
HTML_ATTRIBUTE = re.compile(r"<[a-z](?:[^\s/<>]|<(?![a-z]))*[\s/](?:[^<>]|<(?![a-z]))*=|<(?:style|script)\b", re.IGNORECASE)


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
        self.cache: dict[str, str] = {}
        self.allowed_image_hosts = list(allowed_image_hosts)

    def _has_unsafe_image(self, answer: str) -> bool:
        """A client fetches an image as soon as it renders, so its URL can carry data
        out. Only inline images on allowed hosts pass; any other Markdown image, and
        any HTML tag with an attribute (src, poster, style), counts as unsafe.
        """

        def drop_allowed(match: re.Match[str]) -> str:
            try:
                host = urlsplit(match[1]).hostname
            except ValueError:
                host = None
            return "" if host in self.allowed_image_hosts else match[0]

        rest = INLINE_IMAGE.sub(drop_allowed, answer)
        return "![" in rest or HTML_ATTRIBUTE.search(rest) is not None

    def scrub_pii(self, input_text: str) -> PiiScrubResult:
        cleaned = input_text
        pii_count = 0

        email_regex = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
        cleaned, n_emails = email_regex.subn("<REDACTED_EMAIL>", cleaned)
        pii_count += n_emails

        key_regex = re.compile(r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b")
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
        access_groups: Sequence[str],
        query: str,
        retrieved_chunks: Sequence[str],
        generate_answer: Callable[[], str],
    ) -> CachedDeliveryResult:
        # Retrieved text is untrusted too: check it before it reaches the model.
        for text in (query, *retrieved_chunks):
            if not self.scan_prompt_injection(text).safe:
                return CachedDeliveryResult(
                    delivered=False,
                    answer="Query rejected by security guardrails.",
                    source="HELD_BACK",
                )

        # The whole query, not a redacted copy, which would merge "alice@…" with
        # "bob@…". The hash keeps the raw text out of the cache keys.
        normalized = " ".join(query.lower().split())
        cache_key = hashlib.sha256(
            json.dumps([tenant_id, sorted(set(access_groups)), normalized]).encode()
        ).hexdigest()

        if cache_key in self.cache:
            return CachedDeliveryResult(
                delivered=True,
                answer=self.cache[cache_key],
                source="CACHE",
            )

        scrubbed_answer = self.scrub_pii(generate_answer()).cleaned_text
        if self._has_unsafe_image(scrubbed_answer):
            return CachedDeliveryResult(
                delivered=False,
                answer="Answer withheld by security guardrails.",
                source="HELD_BACK",
            )
        self.cache[cache_key] = scrubbed_answer

        return CachedDeliveryResult(
            delivered=True,
            answer=scrubbed_answer,
            source="GENERATED",
        )


def answer_generator_from_env(
    recorded: Callable[[], str], query: str, retrieved_chunks: Sequence[str]
) -> Callable[[], str]:
    """Offline: ``recorded``, unchanged. With ``LIVE=1``: the answer comes from a
    local model given the query and the retrieved chunks (``shared.live``). The
    pipeline scans both before the call and scrubs the answer after it, so a
    model that echoes an e-mail address or an injected image link is caught."""
    live = live_provider()
    if live is None:
        return recorded
    system = "Answer the question using only these retrieved passages:\n\n" + "\n\n".join(
        retrieved_chunks
    )
    return lambda: chat_text(live, query, system)
