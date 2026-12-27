"""Exercise 35.2 starter: a retry policy that reads the provider's own signals.

Implement ``RetryPolicy.retryable`` and ``RetryPolicy.decide``. The rules:

- a 2xx response is not retried;
- an ``x-should-retry`` header of ``true`` or ``false`` wins over everything
  else that follows;
- otherwise a failed connection or a timeout (``status`` is None) and the
  statuses 408, 409, 429 and 500 and above are retryable; nothing else is;
- no retry once ``attempt`` has reached ``max_retries``;
- a ``retry-after`` header (seconds) is the delay, unless it is longer than
  ``max_retry_after_s``: then give up, so the caller can fall back;
- otherwise wait ``rand() * min(cap_s, base_s * 2**attempt)``: exponential
  backoff with full jitter.
"""

from __future__ import annotations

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
        # TODO: x-should-retry first, then the status rules.
        return True

    def decide(
        self, attempt: int, response: ProviderResponse, rand: Callable[[], float]
    ) -> RetryDecision:
        """``attempt`` counts the failed attempts so far, from 0 for the first."""
        # TODO: success, not retryable, budget, retry-after, then backoff.
        return RetryDecision(True, 1.0, "always retry")
