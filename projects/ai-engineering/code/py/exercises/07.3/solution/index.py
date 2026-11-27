"""Retry a model call with backoff that listens to the server first.

Contract (the tests check exactly this):
- `call()` returns a reply {"status": int, "headers": {lower-case name: value}}.
  Statuses 429, 500, 502, 503, 504 and 529 are retried; any other reply is returned at
  once. An exception from `call` propagates unchanged and is not retried.
- Before a retry, sleep `server_delay_ms(headers, now())` when it gives a number;
  otherwise sleep `random() * min(max_delay_ms, base_delay_ms * 2 ** (attempt - 1))`
  ("full jitter"), where `attempt` is the number of calls made so far.
- If the server asks for more than `max_delay_ms`, raise RuntimeError with "too long"
  in the message, without sleeping.
- After `max_attempts` calls that all needed a retry, raise RuntimeError with
  "gave up after N attempts" in the message.
- Options: `max_attempts` a positive int; `base_delay_ms` and `max_delay_ms` finite and
  nonnegative. Anything else raises ValueError before the first call.

`server_delay_ms` reads, in order of precedence:
1. `retry-after` in seconds ("2", "1.5"); other forms are ignored.
2. OpenAI's `x-ratelimit-reset-requests` / `-tokens` durations ("250ms", "1s", "6m0s",
   "1h2m3.5s"); the larger value wins.
3. Claude's `anthropic-ratelimit-*-reset` RFC 3339 times; the latest wins, and a time
   already passed means 0.
It returns None when none of these is present and valid.
"""

import math
import re
from collections.abc import Callable, Mapping
from datetime import datetime
from typing import Any

RETRYABLE = {429, 500, 502, 503, 504, 529}
UNITS = {"h": 3_600_000, "m": 60_000, "s": 1000, "ms": 1}
PART = re.compile(r"(\d+(?:\.\d+)?)(ms|h|m|s)")


# region duration
def duration_ms(text: str) -> float | None:
    """ "6m0s" -> 360000. Units h, m, s and ms; a missing or unknown unit is invalid."""
    parts = list(PART.finditer(text))
    if not parts or "".join(p.group(0) for p in parts) != text:
        return None
    return sum(float(p.group(1)) * UNITS[p.group(2)] for p in parts)


# endregion duration


def _rfc3339_ms(text: str) -> float | None:
    try:
        moment = datetime.fromisoformat(text.strip())  # accepts a trailing Z since 3.11
    except ValueError:
        return None
    return None if moment.tzinfo is None else moment.timestamp() * 1000


def server_delay_ms(headers: Mapping[str, str], now_ms: float) -> float | None:
    retry_after = headers.get("retry-after", "").strip()
    if re.fullmatch(r"\d+(\.\d+)?", retry_after):
        return float(retry_after) * 1000

    openai = [
        ms
        for name in ("x-ratelimit-reset-requests", "x-ratelimit-reset-tokens")
        if name in headers and (ms := duration_ms(headers[name].strip())) is not None
    ]
    if openai:
        return max(openai)

    claude = [
        ms
        for name, value in headers.items()
        if re.fullmatch(r"anthropic-ratelimit-.+-reset", name)
        and (ms := _rfc3339_ms(value)) is not None
    ]
    if claude:
        return max(0.0, max(claude) - now_ms)
    return None


def with_retry(
    call: Callable[[], Any],
    *,
    max_attempts: int,
    base_delay_ms: float,
    max_delay_ms: float,
    sleep: Callable[[float], object],
    now: Callable[[], float],
    random: Callable[[], float],
) -> Any:
    if (
        type(max_attempts) is not int
        or max_attempts < 1
        or not all(math.isfinite(n) and n >= 0 for n in (base_delay_ms, max_delay_ms))
    ):
        raise ValueError("max_attempts must be a positive int; delays finite and nonnegative")
    attempt = 1
    while True:
        reply = call()
        if reply["status"] not in RETRYABLE:
            return reply
        if attempt == max_attempts:
            raise RuntimeError(f"gave up after {max_attempts} attempts (last status {reply['status']})")
        asked = server_delay_ms(reply["headers"], now())
        if asked is not None and asked > max_delay_ms:
            raise RuntimeError(f"server asked to wait {asked} ms: too long (max {max_delay_ms} ms)")
        backoff = min(max_delay_ms, base_delay_ms * 2 ** (attempt - 1))
        sleep(asked if asked is not None else random() * backoff)
        attempt += 1
