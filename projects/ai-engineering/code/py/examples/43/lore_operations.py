"""Chapter 43 example: operating Lore (capstone v7), with every number computed here.

1. A token quota that reserves before the call and settles or refunds after it.
2. A provider policy that reads stored facts about a provider, never its name.
3. A canary that takes a stable share of users and a breaker that sends them back.
4. A migration gate that looks at the cases, not only at the mean.
5. SLO alerting on burn rate over a long and a short window.

The tenants, users, scores and request counts are EXAMPLE data. No model runs.
Run: uv run python examples/43/lore_operations.py
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass


# region quota
@dataclass
class Quota:
    """A monthly token quota. Reserve an estimate first; settle with the real count."""

    limit: int
    used: int = 0

    def reserve(self, estimate: int) -> bool:
        if self.used + estimate > self.limit:
            return False
        self.used += (
            estimate  # taken now, so two calls at once cannot both get the last tokens
        )
        return True

    def settle(self, estimate: int, actual: int) -> None:
        self.used += actual - estimate

    def refund(self, estimate: int) -> None:
        self.used -= estimate


def guarded_call(quota: Quota, estimate: int, provider: Callable[[], int]) -> str:
    """Call the provider only when the reservation succeeds; give tokens back if it fails."""
    if not quota.reserve(estimate):
        return "429 quota exceeded (provider not called)"
    try:
        actual = provider()
    except RuntimeError:
        quota.refund(estimate)
        return "502 provider failed (estimate refunded)"
    quota.settle(estimate, actual)
    return f"200 used {actual}"


# endregion quota


# region policy
@dataclass(frozen=True)
class ProviderFacts:
    local: bool
    retains_data: bool


@dataclass(frozen=True)
class TenantPolicy:
    allowed: tuple[str, ...]
    require_local: bool
    zero_retention: bool


def route_allowed(
    policy: TenantPolicy, name: str, providers: dict[str, ProviderFacts]
) -> str:
    """The stored facts decide. A provider called "local-gpu" is not local unless they say so."""
    if name not in policy.allowed:
        return "refused: not on the tenant's list"
    facts = providers.get(name)
    if facts is None:
        return "refused: no stored facts for this provider"
    if policy.require_local and not facts.local:
        return "refused: not local"
    if policy.zero_retention and facts.retains_data:
        return "refused: retains data"
    return "allowed"


# endregion policy


# region canary
def bucket_of(tenant_id: str, user_id: str) -> int:
    """The same user always lands in the same bucket, so their answers do not flip."""
    owner = json.dumps([tenant_id, user_id], separators=(",", ":"))
    return int(hashlib.sha256(owner.encode()).hexdigest()[:8], 16) % 100


@dataclass
class Canary:
    weight: int
    max_consecutive_errors: int
    consecutive_errors: int = 0
    tripped: bool = False

    def route(self, bucket: int) -> str:
        return "canary" if not self.tripped and bucket < self.weight else "primary"

    def record(self, ok: bool) -> None:
        self.consecutive_errors = 0 if ok else self.consecutive_errors + 1
        if self.consecutive_errors >= self.max_consecutive_errors:
            self.tripped = True


# endregion canary


# region gate
def mean(xs: list[float]) -> float:
    # A plain loop, as in the TypeScript track: Python 3.12's sum() rounds differently.
    total = 0.0
    for x in xs:
        total += x
    return total / len(xs)


def migration_gate(
    baseline: list[float], candidate: list[float], critical: list[int], min_gain: float
) -> dict[str, object]:
    """Promote only on a real gain that does not cost any critical case."""
    gain = mean(candidate) - mean(baseline)
    worse = [i for i, b in enumerate(baseline) if candidate[i] < b]
    critical_worse = [i for i in worse if i in critical]
    promote = gain >= min_gain and not critical_worse
    return {
        "gain": gain,
        "worse": worse,
        "critical_worse": critical_worse,
        "promote": promote,
    }


# endregion gate


# region burn
def burn_rate(errors: int, total: int, slo: float) -> float:
    """How fast the error budget burns: 1.0 spends exactly the budget over the SLO period."""
    return errors / total / (1 - slo)


def should_page(
    long: tuple[int, int], short: tuple[int, int], slo: float, threshold: float
) -> dict[str, float | bool]:
    """Page only when both the long window and the short window burn fast enough."""
    lng = burn_rate(*long, slo)
    sht = burn_rate(*short, slo)
    return {"long": lng, "short": sht, "page": lng >= threshold and sht >= threshold}


# endregion burn


def main() -> None:
    print("1. Quota: reserve, then settle or refund")
    quota = Quota(5000)

    def fails() -> int:
        raise RuntimeError("provider timeout")

    calls: list[tuple[str, int, Callable[[], int]]] = [
        ("chat", 1200, lambda: 900),
        ("agent step", 1200, fails),
        ("digest", 4500, lambda: 4100),
        ("chat", 1200, lambda: 1350),
    ]
    provider_calls = 0
    for what, estimate, provider in calls:

        def counted(p: Callable[[], int] = provider) -> int:
            nonlocal provider_calls
            provider_calls += 1
            return p()

        outcome = guarded_call(quota, estimate, counted)
        print(
            f"   {what:<10} estimate {estimate:>4} -> {outcome}; used {quota.used}/{quota.limit}"
        )
    print(f"   provider calls: {provider_calls} of {len(calls)}")

    print("\n2. Policy: stored facts, not names")
    providers = {
        "ollama_local": ProviderFacts(local=True, retains_data=False),
        "local-gpu-proxy": ProviderFacts(local=False, retains_data=False),
        "hosted_eu": ProviderFacts(local=False, retains_data=True),
    }
    tenants = [
        (
            "kestrel",
            TenantPolicy(("ollama_local", "local-gpu-proxy", "hosted_eu"), False, True),
        ),
        ("osprey", TenantPolicy(("ollama_local", "local-gpu-proxy"), True, True)),
    ]
    for tenant, policy in tenants:
        for name in ["ollama_local", "local-gpu-proxy", "hosted_eu"]:
            print(
                f"   {tenant:<7} -> {name:<15} {route_allowed(policy, name, providers)}"
            )

    print("\n3. Canary: a stable 10% of users, and a breaker")
    canary = Canary(10, 3)
    users = [f"user-{i:03d}" for i in range(1000)]

    def share() -> int:
        return sum(
            1 for u in users if canary.route(bucket_of("kestrel", u)) == "canary"
        )

    print(f"   users on the canary: {share()} of {len(users)}")
    b = bucket_of("kestrel", "user-007")
    print(
        f"   user-007 bucket {b}, again {bucket_of('kestrel', 'user-007')}: {canary.route(b)}"
    )
    for i, ok in enumerate([True, False, True, False, False, False]):
        canary.record(ok)
        tripped = "true" if canary.tripped else "false"
        print(
            f"   canary call {i + 1}: {'ok  ' if ok else 'fail'} "
            f"consecutive errors {canary.consecutive_errors} tripped {tripped}"
        )
    print(f"   users on the canary after the trip: {share()}")

    print("\n4. Migration gate: the mean and the cases")
    baseline = [0.9, 0.8, 0.7, 0.9, 0.6, 0.95, 0.75, 0.8, 0.9, 0.7]
    candidates = [
        ("candidate A", [0.95, 0.85, 0.8, 0.9, 0.7, 0.75, 0.85, 0.85, 0.95, 0.8]),
        ("candidate B", [0.92, 0.82, 0.78, 0.88, 0.66, 0.95, 0.8, 0.84, 0.9, 0.74]),
    ]
    critical = [5]  # case 6: the outage runbook question
    print(f"   baseline mean {mean(baseline):.2f}; critical case: 6")
    for name, scores in candidates:
        g = migration_gate(baseline, scores, critical, 0.02)
        gain = float(g["gain"])  # type: ignore[arg-type]
        worse = ", ".join(str(i + 1) for i in g["worse"]) or "none"  # type: ignore[attr-defined]
        verdict = "promote" if g["promote"] else "hold"
        sign = "+" if gain >= 0 else ""
        print(
            f"   {name}: mean {mean(scores):.2f} gain {sign}{gain:.2f} worse on: {worse} -> {verdict}"
        )

    print("\n5. SLO 99.5%: page on burn rate, two windows")
    slo = 0.995
    checks = [
        ("1 h / 5 min at 14.4", (120, 2000), (15, 160), 14.4),
        ("6 h / 30 min at 6", (400, 12000), (70, 1000), 6.0),
        ("after the fix, 1 h / 5 min", (310, 2000), (0, 170), 14.4),
    ]
    for name, long, short, threshold in checks:
        r = should_page(long, short, slo, threshold)
        print(
            f"   {name:<27} long {r['long']:>5.2f} short {r['short']:>5.2f} -> "
            f"{'PAGE' if r['page'] else 'no page'}"
        )


if __name__ == "__main__":
    main()
