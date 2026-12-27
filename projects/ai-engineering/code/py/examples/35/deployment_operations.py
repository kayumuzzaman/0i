"""Chapter 35: a staged canary behind tenant policy, with automatic rollback.

What the code does, in the order a request meets it:

1. Tenant policy first. A tenant's region and its need for zero data
   retention decide which releases it may reach at all. A canary weight can
   never send a request somewhere its policy forbids.
2. Sticky buckets. A user's bucket is FNV-1a(user id) mod 100, so a user
   stays on one release for every turn, and raising the canary from 5% to
   25% keeps everyone who was already in it.
3. Stages with evidence. The canary goes 1% -> 5% -> 25% -> 50% -> 100%.
   A stage is left only after a minimum number of candidate requests with
   a bad rate under the limit. Bad means an error OR an answer that came
   back with HTTP 200 and failed its schema. A breach after the minimum
   sample rolls everybody back to the baseline.
4. Cost per tenant. Every served request is charged to its tenant, so the
   bill can be split.

Traffic and outcomes are scripted EXAMPLE data: whether a candidate answer
is bad is decided by a hash of the request id, so both language tracks see
the same requests. Nothing is deployed. The TypeScript twin,
deployment_operations.ts, prints the same.
"""

from __future__ import annotations

from dataclasses import dataclass, field

STAGES = (1, 5, 25, 50, 100)


def fnv1a(text: str) -> int:
    h = 2166136261
    for ch in text.encode("utf-8"):
        h = ((h ^ ch) * 16777619) & 0xFFFFFFFF
    return h


def bucket(user_id: str) -> int:
    return fnv1a(user_id) % 100


@dataclass(frozen=True)
class Release:
    version: str
    regions: tuple[str, ...]
    zero_retention: bool
    usd_per_1k_tokens: float


@dataclass(frozen=True)
class Tenant:
    tenant_id: str
    region: str
    needs_zero_retention: bool


def allowed(release: Release, tenant: Tenant) -> bool:
    return tenant.region in release.regions and (
        release.zero_retention or not tenant.needs_zero_retention
    )


@dataclass
class Rollout:
    baseline: Release
    candidate: Release
    min_samples: int = 60
    max_bad_rate: float = 0.05
    stage: int = 0
    rolled_back: bool = False
    stage_calls: int = 0
    stage_bad: int = 0
    log: list[str] = field(default_factory=list[str])

    @property
    def percent(self) -> int:
        return 0 if self.rolled_back else STAGES[self.stage]

    def choose(self, user_id: str, tenant: Tenant) -> Release | None:
        if bucket(user_id) < self.percent and allowed(self.candidate, tenant):
            return self.candidate
        return self.baseline if allowed(self.baseline, tenant) else None

    def record(self, request_no: int, bad: bool) -> None:
        """Called for every candidate answer, in order."""
        if self.rolled_back:
            return
        self.stage_calls += 1
        self.stage_bad += int(bad)
        if self.stage_calls < self.min_samples:
            return
        rate = self.stage_bad / self.stage_calls
        if rate > self.max_bad_rate:
            self.log.append(
                f"request {request_no}: ROLLBACK at {self.percent}% "
                f"({self.stage_bad}/{self.stage_calls} bad = {rate * 100:.1f}%)"
            )
            self.rolled_back = True
        elif self.stage < len(STAGES) - 1:
            self.log.append(
                f"request {request_no}: {self.percent}% -> {STAGES[self.stage + 1]}% "
                f"({self.stage_bad}/{self.stage_calls} bad)"
            )
            self.stage += 1
            self.stage_calls = self.stage_bad = 0


def run(title: str, candidate_bad_percent: int, requests: int = 20000) -> None:
    print(f"== {title}")
    baseline = Release("v3.2.0", ("eu", "us"), True, 0.0064)
    candidate = Release("v3.3.0", ("us",), True, 0.0069)
    tenants = [
        Tenant("kestrel-eu", "eu", True),
        Tenant("kestrel-us", "us", False),
        Tenant("kestrel-ap", "ap", False),  # no release serves this region
    ]
    rollout = Rollout(baseline, candidate)
    served = {"v3.2.0": 0, "v3.3.0": 0, "rejected": 0}
    spend = {t.tenant_id: 0.0 for t in tenants}
    seen: dict[str, str] = {}
    switched = 0
    eu_on_candidate = 0
    for i in range(1, requests + 1):
        user_id = f"user-{i % 500}"
        tenant = tenants[(i % 500) % 3]
        percent = rollout.percent
        release = rollout.choose(user_id, tenant)
        if release is None:
            served["rejected"] += 1
            continue
        served[release.version] += 1
        tokens = 900 + fnv1a(f"tokens-{i}") % 600
        spend[tenant.tenant_id] += tokens / 1000 * release.usd_per_1k_tokens
        if tenant.tenant_id == "kestrel-eu" and release is candidate:
            eu_on_candidate += 1
        # A user must not change release while the percentage stays the same.
        key = f"{user_id}@{percent}"
        if seen.get(key, release.version) != release.version:
            switched += 1
        seen[key] = release.version
        if release is candidate:
            rollout.record(i, fnv1a(f"req-{i}") % 100 < candidate_bad_percent)
    for line in rollout.log:
        print(f"  {line}")
    final = "rolled back to v3.2.0" if rollout.rolled_back else f"candidate at {rollout.percent}%"
    print(f"  final: {final}")
    print(
        f"  served: v3.2.0 {served['v3.2.0']}, v3.3.0 {served['v3.3.0']}, "
        f"rejected {served['rejected']}"
    )
    print(f"  kestrel-eu requests on v3.3.0 (it has no EU endpoint): {eu_on_candidate}")
    print(f"  users who changed release within a stage: {switched}")
    for tenant_id, usd in spend.items():
        print(f"  spend {tenant_id}: ${usd:.2f}")


def main() -> None:
    print("=== Chapter 35: staged canary with tenant policy (EXAMPLE traffic) ===")
    users = [f"user-{n}" for n in range(500)]
    in5 = {u for u in users if bucket(u) < 5}
    in25 = {u for u in users if bucket(u) < 25}
    print(f"users in a 5% canary: {len(in5)} of 500; in a 25% canary: {len(in25)}")
    print(f"everyone in the 5% canary is still in at 25%: {str(in5 <= in25).lower()}")
    run("a healthy candidate (about 1% bad answers)", 1)
    run("a candidate whose answers fail their schema (about 8% bad, all HTTP 200)", 8)


if __name__ == "__main__":
    main()
