// Chapter 35: a staged canary behind tenant policy, with automatic rollback.
//
// In the order a request meets it:
// 1. Tenant policy first. A tenant's region and its need for zero data
//    retention decide which releases it may reach at all. A canary weight can
//    never send a request somewhere its policy forbids.
// 2. Sticky buckets. A user's bucket is FNV-1a(user id) mod 100, so a user
//    stays on one release for every turn, and raising the canary from 5% to
//    25% keeps everyone who was already in it.
// 3. Stages with evidence: 1% -> 5% -> 25% -> 50% -> 100%. A stage is left
//    only after a minimum number of candidate requests with a bad rate under
//    the limit. Bad means an error OR an HTTP 200 answer that failed its
//    schema. A breach after the minimum sample rolls everybody back.
// 4. Cost per tenant. Every served request is charged to its tenant.
//
// Traffic and outcomes are scripted EXAMPLE data, decided by a hash of the
// request id, so both tracks see the same requests. Nothing is deployed. The
// Python twin, deployment_operations.py, prints the same.

export const STAGES = [1, 5, 25, 50, 100];

export function fnv1a(text: string): number {
  let h = 2166136261;
  for (const byte of new TextEncoder().encode(text))
    h = Math.imul(h ^ byte, 16777619) >>> 0;
  return h;
}

export const bucket = (userId: string) => fnv1a(userId) % 100;

export interface Release {
  version: string;
  regions: string[];
  zeroRetention: boolean;
  usdPer1kTokens: number;
}

export interface Tenant {
  tenantId: string;
  region: string;
  needsZeroRetention: boolean;
}

export const allowed = (r: Release, t: Tenant) =>
  r.regions.includes(t.region) && (r.zeroRetention || !t.needsZeroRetention);

export class Rollout {
  stage = 0;
  rolledBack = false;
  stageCalls = 0;
  stageBad = 0;
  log: string[] = [];
  readonly baseline: Release;
  readonly candidate: Release;
  readonly minSamples: number;
  readonly maxBadRate: number;

  constructor(
    baseline: Release,
    candidate: Release,
    minSamples = 60,
    maxBadRate = 0.05,
  ) {
    this.baseline = baseline;
    this.candidate = candidate;
    this.minSamples = minSamples;
    this.maxBadRate = maxBadRate;
  }

  get percent(): number {
    return this.rolledBack ? 0 : STAGES[this.stage];
  }

  choose(userId: string, tenant: Tenant): Release | null {
    if (bucket(userId) < this.percent && allowed(this.candidate, tenant))
      return this.candidate;
    return allowed(this.baseline, tenant) ? this.baseline : null;
  }

  /** Called for every candidate answer, in order. */
  record(requestNo: number, bad: boolean): void {
    if (this.rolledBack) return;
    this.stageCalls += 1;
    this.stageBad += bad ? 1 : 0;
    if (this.stageCalls < this.minSamples) return;
    const rate = this.stageBad / this.stageCalls;
    if (rate > this.maxBadRate) {
      this.log.push(
        `request ${requestNo}: ROLLBACK at ${this.percent}% ` +
          `(${this.stageBad}/${this.stageCalls} bad = ${(rate * 100).toFixed(1)}%)`,
      );
      this.rolledBack = true;
    } else if (this.stage < STAGES.length - 1) {
      this.log.push(
        `request ${requestNo}: ${this.percent}% -> ${STAGES[this.stage + 1]}% (${this.stageBad}/${this.stageCalls} bad)`,
      );
      this.stage += 1;
      this.stageCalls = 0;
      this.stageBad = 0;
    }
  }
}

function run(
  title: string,
  candidateBadPercent: number,
  requests = 20000,
): void {
  console.log(`== ${title}`);
  const baseline: Release = {
    version: "v3.2.0",
    regions: ["eu", "us"],
    zeroRetention: true,
    usdPer1kTokens: 0.0064,
  };
  const candidate: Release = {
    version: "v3.3.0",
    regions: ["us"],
    zeroRetention: true,
    usdPer1kTokens: 0.0069,
  };
  const tenants: Tenant[] = [
    { tenantId: "kestrel-eu", region: "eu", needsZeroRetention: true },
    { tenantId: "kestrel-us", region: "us", needsZeroRetention: false },
    { tenantId: "kestrel-ap", region: "ap", needsZeroRetention: false }, // no release serves this region
  ];
  const rollout = new Rollout(baseline, candidate);
  const served: Record<string, number> = {
    "v3.2.0": 0,
    "v3.3.0": 0,
    rejected: 0,
  };
  const spend = new Map(tenants.map((t) => [t.tenantId, 0]));
  const seen = new Map<string, string>();
  let switched = 0;
  let euOnCandidate = 0;
  for (let i = 1; i <= requests; i++) {
    const userId = `user-${i % 500}`;
    const tenant = tenants[(i % 500) % 3];
    const percent = rollout.percent;
    const release = rollout.choose(userId, tenant);
    if (release === null) {
      served.rejected += 1;
      continue;
    }
    served[release.version] += 1;
    const tokens = 900 + (fnv1a(`tokens-${i}`) % 600);
    spend.set(
      tenant.tenantId,
      (spend.get(tenant.tenantId) ?? 0) +
        (tokens / 1000) * release.usdPer1kTokens,
    );
    if (tenant.tenantId === "kestrel-eu" && release === candidate)
      euOnCandidate += 1;
    // A user must not change release while the percentage stays the same.
    const key = `${userId}@${percent}`;
    if ((seen.get(key) ?? release.version) !== release.version) switched += 1;
    seen.set(key, release.version);
    if (release === candidate)
      rollout.record(i, fnv1a(`req-${i}`) % 100 < candidateBadPercent);
  }
  for (const line of rollout.log) console.log(`  ${line}`);
  const final = rollout.rolledBack
    ? "rolled back to v3.2.0"
    : `candidate at ${rollout.percent}%`;
  console.log(`  final: ${final}`);
  console.log(
    `  served: v3.2.0 ${served["v3.2.0"]}, v3.3.0 ${served["v3.3.0"]}, rejected ${served.rejected}`,
  );
  console.log(
    `  kestrel-eu requests on v3.3.0 (it has no EU endpoint): ${euOnCandidate}`,
  );
  console.log(`  users who changed release within a stage: ${switched}`);
  for (const [tenantId, usd] of spend)
    console.log(`  spend ${tenantId}: $${usd.toFixed(2)}`);
}

function main(): void {
  console.log(
    "=== Chapter 35: staged canary with tenant policy (EXAMPLE traffic) ===",
  );
  const users = Array.from({ length: 500 }, (_, n) => `user-${n}`);
  const in5 = users.filter((u) => bucket(u) < 5);
  const in25 = new Set(users.filter((u) => bucket(u) < 25));
  console.log(
    `users in a 5% canary: ${in5.length} of 500; in a 25% canary: ${in25.size}`,
  );
  console.log(
    `everyone in the 5% canary is still in at 25%: ${in5.every((u) => in25.has(u))}`,
  );
  run("a healthy candidate (about 1% bad answers)", 1);
  run(
    "a candidate whose answers fail their schema (about 8% bad, all HTTP 200)",
    8,
  );
}

main();
