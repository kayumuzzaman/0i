"""Exercise 35.2 solution: a retry policy that reads the provider's own signals.

The rules follow Anthropic's documented SDK behaviour (Errors page, checked
27 December 2026): obey an ``x-should-retry`` header when the response has
one; otherwise retry connection errors and timeouts and the statuses 408,
409, 429 and 500 and above; wait as long as ``retry-after`` says, otherwise
back off exponentially from 0.5 s up to 8 s. Two choices are this book's,
not the SDK's: full jitter on the backoff, and giving up (so the caller can
fall back) when ``retry-after`` asks for more than ``max_retry_after_s``.
HTTP also allows a date in ``retry-after``; this policy reads only seconds
and treats anything else as no header, so the usual backoff applies.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field


@dataclass(frozen=True)
class ProviderResponse:
    status: int | None  # None: the connection failed or timed out
    headers: dict[str, str] = field(default_factory=dict[str, str])  # lower-case names


@dataclass(frozen=True)
class RetryDecision:
    retry: bool
    delay_s: float
    reason: str


@dataclass(frozen=True)
class RetryPolicy:
    max_retries: int = 2
    base_s: float = 0.5
    cap_s: float = 8.0
    max_retry_after_s: float = 60.0

    def retryable(self, response: ProviderResponse) -> bool:
        flag = response.headers.get("x-should-retry")
        if flag in ("true", "false"):
            return flag == "true"
        if response.status is None:
            return True
        return response.status in (408, 409, 429) or response.status >= 500

    def decide(
        self, attempt: int, response: ProviderResponse, rand: Callable[[], float]
    ) -> RetryDecision:
        """``attempt`` counts the failed attempts so far, from 0 for the first."""
        if response.status is not None and 200 <= response.status < 300:
            return RetryDecision(False, 0.0, "succeeded")
        if not self.retryable(response):
            return RetryDecision(False, 0.0, "not retryable")
        if attempt >= self.max_retries:
            return RetryDecision(False, 0.0, "retry budget spent")
        header = response.headers.get("retry-after", "")
        if re.fullmatch(r"[0-9]+(\.[0-9]+)?", header):
            wait = float(header)
            if wait > self.max_retry_after_s:
                return RetryDecision(False, 0.0, f"retry-after {wait:g} s is too long: fall back")
            return RetryDecision(True, wait, "retry-after")
        ceiling = min(self.cap_s, self.base_s * 2**attempt)
        return RetryDecision(True, rand() * ceiling, "backoff with full jitter")
