"""Chapter 35: a provider outage, with retries, a circuit breaker and fallbacks.

A simulated five minutes of traffic, one request every 2 seconds, on a
simulated clock (nothing sleeps and nothing calls a network):

- The primary provider is healthy, then answers every call with HTTP 529
  (overloaded) from t=60 s to t=180 s, then recovers.
- In the second scenario the secondary provider is also down, from t=100 s
  to t=140 s: a correlated outage.

The client under test:

1. Retries a retryable error at most twice, with exponential backoff and
   full jitter (a seeded generator, so both tracks draw the same numbers).
2. Keeps a circuit breaker on the primary: after 5 failed attempts in a
   row it OPENS and stops sending traffic for 30 s, then lets one probe
   through (HALF-OPEN). A good probe closes it; a bad one opens it again.
3. Falls back, per request: primary, then the secondary provider (a
   release that passed the same eval gate), then a degraded answer that
   is honest about it ("search results only").

It is compared with a naive client that retries the primary without a
breaker. All timings are EXAMPLE values chosen for the book. The
TypeScript twin, outage_fallback.ts, prints the same.
"""

from __future__ import annotations

from dataclasses import dataclass, field


class Rng:
    """Park-Miller minimal standard generator: exact in both languages."""

    def __init__(self, seed: int) -> None:
        self.state = seed

    def next(self) -> float:
        self.state = self.state * 48271 % 2147483647
        return self.state / 2147483647


@dataclass
class Provider:
    name: str
    down: list[tuple[float, float]]
    ok_latency: float
    calls: int = 0

    def call(self, now: float) -> tuple[bool, float]:
        """Return (succeeded, seconds the attempt took)."""
        self.calls += 1
        if any(start <= now < end for start, end in self.down):
            return False, 0.3  # a fast 529
        return True, self.ok_latency


@dataclass
class Breaker:
    threshold: int = 5
    cooldown: float = 30.0
    state: str = "CLOSED"
    failures: int = 0
    opened_at: float = 0.0
    log: list[str] = field(default_factory=list[str])

    def allow(self, now: float) -> bool:
        if self.state == "OPEN" and now - self.opened_at >= self.cooldown:
            self.state = "HALF-OPEN"
            self.log.append(f"t={now:5.1f}s HALF-OPEN: one probe goes through")
            return True
        return self.state == "CLOSED"  # HALF-OPEN: wait for the result of the probe

    def success(self, now: float) -> None:
        if self.state == "HALF-OPEN":
            self.log.append(f"t={now:5.1f}s CLOSED: the probe succeeded")
        self.state, self.failures = "CLOSED", 0

    def failure(self, now: float) -> None:
        self.failures += 1
        if self.state == "HALF-OPEN":
            self.log.append(f"t={now:5.1f}s OPEN again: the probe failed")
            self.state, self.opened_at = "OPEN", now
        elif self.failures >= self.threshold:
            self.log.append(f"t={now:5.1f}s OPEN after {self.failures} failed attempts in a row")
            self.state, self.opened_at = "OPEN", now


def call_with_retries(
    provider: Provider, start: float, rng: Rng, breaker: Breaker | None, max_retries: int = 2
) -> tuple[bool, float]:
    """Try one provider. Return (succeeded, seconds spent)."""
    spent = 0.0
    for attempt in range(max_retries + 1):
        now = start + spent
        if breaker is not None and not breaker.allow(now):
            return False, spent
        ok, took = provider.call(now)
        spent += took
        if ok:
            if breaker is not None:
                breaker.success(start + spent)
            return True, spent
        if breaker is not None:
            breaker.failure(start + spent)
            if breaker.state == "OPEN":
                return False, spent
        if attempt < max_retries:
            spent += rng.next() * 0.5 * 2**attempt  # full jitter: 0..0.5, 0..1.0
    return False, spent


def p95(values: list[float]) -> float:
    ordered = sorted(values)
    return ordered[-(-95 * len(ordered) // 100) - 1]


def scenario(title: str, secondary_down: list[tuple[float, float]], use_breaker: bool) -> None:
    print(f"== {title}")
    primary = Provider("primary", [(60.0, 180.0)], 1.2)
    secondary = Provider("secondary", secondary_down, 1.8)
    breaker = Breaker() if use_breaker else None
    rng = Rng(20261227)
    paths = {"primary": 0, "secondary": 0, "degraded": 0}
    waits: list[float] = []
    for n in range(150):
        start = n * 2.0
        ok, spent = call_with_retries(primary, start, rng, breaker)
        if ok:
            paths["primary"] += 1
        else:
            ok2, spent2 = call_with_retries(secondary, start + spent, rng, None, max_retries=1)
            spent += spent2
            paths["secondary" if ok2 else "degraded"] += 1
        waits.append(spent)
    if breaker is not None:
        for line in breaker.log:
            print(f"  {line}")
    print(
        f"  answered by primary {paths['primary']}, secondary {paths['secondary']}, "
        f"degraded {paths['degraded']} (of 150)"
    )
    print(f"  calls sent to the primary: {primary.calls}; to the secondary: {secondary.calls}")
    print(f"  user wait: p95 {p95(waits):.2f} s, worst {max(waits):.2f} s")


def main() -> None:
    print("=== Chapter 35: a provider outage (EXAMPLE timings, simulated clock) ===")
    scenario("naive: retry the primary, then fall back, no breaker", [], use_breaker=False)
    scenario("with a circuit breaker on the primary", [], use_breaker=True)
    scenario("both providers down from 100 s to 140 s", [(100.0, 140.0)], use_breaker=True)


if __name__ == "__main__":
    main()
