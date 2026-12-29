"""Chapter 34: retries with backoff and jitter, timeouts and a deadline, a circuit
breaker, a fallback provider and idempotent writes.

Providers are scripted: each call returns the next recorded outcome, and time is a
simulated clock, so nothing sleeps and every run prints the same lines as
reliability.ts. The jitter comes from the same seeded generator in both languages.
"""

from __future__ import annotations

import importlib.util
import math
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "chapter34_latency", Path(__file__).with_name("latency.py")
)
assert _spec is not None and _spec.loader is not None
_latency = importlib.util.module_from_spec(_spec)
sys.modules["chapter34_latency"] = _latency
_spec.loader.exec_module(_latency)
mulberry32 = _latency.mulberry32


# region retry
@dataclass(frozen=True)
class Outcome:
    status: int
    latency_ms: int
    retry_after_s: int | None = None


class ScriptedProvider:
    def __init__(self, name: str, script: list[Outcome]) -> None:
        self.name = name
        self.script = script
        self.calls = 0

    def call(self) -> Outcome:
        o = self.script[min(self.calls, len(self.script) - 1)]
        self.calls += 1
        return o


def retryable(status: int) -> bool:
    """The statuses the Anthropic SDK retries by default: 408, 409, 429 and 500 and above."""
    return status in (408, 409, 429) or status >= 500


@dataclass(frozen=True)
class RetryPolicy:
    max_attempts: int
    base_ms: int
    cap_ms: int
    attempt_timeout_ms: int
    deadline_ms: int  # the whole call, retries included, must finish by then


def call_with_retries(
    p: ScriptedProvider, policy: RetryPolicy, rand: Callable[[], float], log: list[str]
) -> bool:
    now = 0
    for attempt in range(1, policy.max_attempts + 1):
        if now + policy.attempt_timeout_ms > policy.deadline_ms:
            log.append(
                f"  t={now}ms stop: no time left for another attempt before the {policy.deadline_ms}ms deadline"
            )
            return False
        o = p.call()
        timed_out = o.latency_ms > policy.attempt_timeout_ms
        status = 408 if timed_out else o.status
        now += policy.attempt_timeout_ms if timed_out else o.latency_ms
        log.append(
            f"  t={now}ms attempt {attempt}: {'timed out (408)' if timed_out else status}"
        )
        if status < 400:
            return True
        if not retryable(status):
            log.append("  not retryable: fix the request, do not repeat it")
            return False
        if attempt == policy.max_attempts:
            break
        ceiling = min(policy.cap_ms, policy.base_ms * 2 ** (attempt - 1))
        if o.retry_after_s is not None:
            wait, why = o.retry_after_s * 1000, "retry-after header"
        else:
            wait, why = (
                math.floor(rand() * ceiling),
                f"full jitter, ceiling {ceiling}ms",
            )
        log.append(f"  wait {wait}ms ({why})")
        now += wait
    log.append("  gave up after the last attempt")
    return False


# endregion retry


# region breaker
class CircuitBreaker:
    def __init__(self, threshold: int, cooldown_ms: int) -> None:
        self.threshold = threshold
        self.cooldown_ms = cooldown_ms
        self.state = "CLOSED"
        self._failures = 0
        self._opened_at = 0
        self._probing = False

    def allow(self, now: int) -> bool:
        """May a request go to the provider now? In HALF_OPEN only one probe is let through."""
        if self.state == "OPEN" and now - self._opened_at >= self.cooldown_ms:
            self.state = "HALF_OPEN"
            self._probing = False
        if self.state == "CLOSED":
            return True
        if self.state == "HALF_OPEN" and not self._probing:
            self._probing = True
            return True
        return False

    def success(self) -> None:
        self.state = "CLOSED"
        self._failures = 0
        self._probing = False

    def failure(self, now: int) -> None:
        self._failures += 1
        if self.state == "HALF_OPEN" or self._failures >= self.threshold:
            self.state = "OPEN"
            self._opened_at = now
            self._probing = False


# endregion breaker


# region fallback
def serve(
    now: int,
    breaker: CircuitBreaker,
    primary: ScriptedProvider,
    fallback: ScriptedProvider,
) -> str:
    """Primary behind a breaker, a second provider as fallback. Returns who served the request."""
    if breaker.allow(now):
        o = primary.call()
        if not retryable(o.status):
            # Success, or a mistake in the request itself: either way the provider answered.
            breaker.success()
            if o.status < 400:
                return f"{primary.name} ({o.latency_ms}ms)"
            return f"{primary.name} refused the request with {o.status}: the caller must fix it"
        # The failure is known only when the call ends.
        breaker.failure(now + o.latency_ms)
        f = fallback.call()
        return f"{fallback.name} after a {o.status} ({o.latency_ms + f.latency_ms}ms)"
    f = fallback.call()
    return f"{fallback.name}, breaker open, primary not tried ({f.latency_ms}ms)"


class EmailService:
    """A write that is safe to retry: the same idempotency key returns the stored result."""

    def __init__(self) -> None:
        self.sent = 0
        self._done: dict[str, str] = {}

    def send(self, to: str, key: str | None = None) -> str:
        if key is not None and key in self._done:
            return self._done[key]
        self.sent += 1
        msg_id = f"msg-{self.sent}"
        if key is not None:
            self._done[key] = msg_id
        return msg_id


# endregion fallback


def retry_demo() -> list[str]:
    policy = RetryPolicy(
        max_attempts=4,
        base_ms=500,
        cap_ms=8000,
        attempt_timeout_ms=5000,
        deadline_ms=15000,
    )
    rand = mulberry32(7)
    out: list[str] = []
    cases = [
        (
            "overloaded, then rate limited, then fine",
            [Outcome(529, 300), Outcome(429, 40, retry_after_s=2), Outcome(200, 900)],
        ),
        ("a bad request", [Outcome(400, 60)]),
        ("a provider that hangs", [Outcome(200, 30000)]),
    ]
    for label, script in cases:
        out.append(f"{label}:")
        ok = call_with_retries(ScriptedProvider("p", script), policy, rand, out)
        out.append(f"  result: {'success' if ok else 'failure'}")
    return out


def breaker_demo() -> list[str]:
    breaker = CircuitBreaker(3, 1000)
    events = [
        (0, False),
        (100, False),
        (200, False),
        (300, True),
        (1300, False),
        (1400, True),
        (2400, True),
        (2500, True),
    ]
    out: list[str] = []
    for t, ok in events:
        at = f"t={t:>4}ms"
        if not breaker.allow(t):
            out.append(f"{at} {'rejected without calling':<24} -> {breaker.state}")
            continue
        kind = "probe" if breaker.state == "HALF_OPEN" else "call"
        if ok:
            breaker.success()
        else:
            breaker.failure(t)
        out.append(
            f"{at} {kind + (' succeeded' if ok else ' failed'):<24} -> {breaker.state}"
        )
    return out


def fallback_demo() -> list[str]:
    breaker = CircuitBreaker(3, 1000)
    primary = ScriptedProvider(
        "vendor-a",
        [Outcome(503, 2000), Outcome(503, 2000), Outcome(503, 2000), Outcome(200, 700)],
    )
    fallback = ScriptedProvider("vendor-b", [Outcome(200, 450)])
    out = [
        f"request {i + 1} at t={t}ms: {serve(t, breaker, primary, fallback)}"
        for i, t in enumerate([0, 2500, 5000, 7500, 7600, 8100])
    ]
    mail = EmailService()
    mail.send(
        "dana@acme.example", "reply-8812"
    )  # the provider sent it, but the response was lost
    mail.send(
        "dana@acme.example", "reply-8812"
    )  # so the client retried with the same key
    plain = EmailService()
    plain.send("dana@acme.example")
    plain.send("dana@acme.example")
    out.append(
        f"emails sent after one retry: with an idempotency key {mail.sent}, without {plain.sent}"
    )
    return out


SECTIONS = {
    "retry": ("Retries: backoff with full jitter, retry-after, a deadline", retry_demo),
    "breaker": ("A circuit breaker: threshold 3, cooldown 1000 ms", breaker_demo),
    "fallback": ("Fallback to a second provider, and idempotent writes", fallback_demo),
}

if __name__ == "__main__":
    wanted = sys.argv[1:2] or list(SECTIONS)
    for i, key in enumerate(wanted):
        title, demo = SECTIONS[key]
        print(f"{chr(10) if i else ''}== {title} ==")
        for line in demo():
            print(line)
