"""Exercise 42.2 Starter: Indirect Prompt Injection Detector."""

from __future__ import annotations

from typing import TypedDict


class IndirectScanResult(TypedDict, total=False):
    isMalicious: bool
    category: str


class IndirectInjectionDetector:
    def scan(self, document_excerpt: str) -> IndirectScanResult:
        # TODO: Detect hidden injection patterns in retrieved documents
        return {"isMalicious": False}
