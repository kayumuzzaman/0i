/**
 * Chapter 43 example: operating Lore (capstone v7), with every number computed here.
 *
 * 1. A token quota that reserves before the call and settles or refunds after it.
 * 2. A provider policy that reads stored facts about a provider, never its name.
 * 3. A canary that takes a stable share of users and a breaker that sends them back.
 * 4. A migration gate that looks at the cases, not only at the mean.
 * 5. SLO alerting on burn rate over a long and a short window.
 *
 * The tenants, users, scores and request counts are EXAMPLE data. No model runs.
 * Run: node examples/43/lore_operations.ts
 */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// #region quota
/** A monthly token quota. Reserve an estimate first; settle with the real count. */
export class Quota {
  readonly limit: number;
  used = 0;

  constructor(limit: number) {
    this.limit = limit;
  }

  reserve(estimate: number): boolean {
    if (this.used + estimate > this.limit) return false;
    this.used += estimate; // taken now, so two calls at once cannot both get the last tokens
    return true;
  }

  settle(estimate: number, actual: number): void {
    this.used += actual - estimate;
  }

  refund(estimate: number): void {
    this.used -= estimate;
  }
}

/** Call the provider only when the reservation succeeds; give tokens back if it fails. */
export function guardedCall(
  quota: Quota,
  estimate: number,
  provider: () => number,
): string {
  if (!quota.reserve(estimate))
    return "429 quota exceeded (provider not called)";
  try {
    const actual = provider();
    quota.settle(estimate, actual);
    return `200 used ${actual}`;
  } catch {
    quota.refund(estimate);
    return "502 provider failed (estimate refunded)";
  }
}
// #endregion quota

// #region policy
export interface ProviderFacts {
  local: boolean;
  retainsData: boolean;
}
export interface TenantPolicy {
  allowed: string[];
  requireLocal: boolean;
  zeroRetention: boolean;
}

/** The stored facts decide. A provider called "local-gpu" is not local unless they say so. */
export function routeAllowed(
  policy: TenantPolicy,
  name: string,
  providers: Map<string, ProviderFacts>,
): string {
  if (!policy.allowed.includes(name))
    return "refused: not on the tenant's list";
  const facts = providers.get(name);
  if (!facts) return "refused: no stored facts for this provider";
  if (policy.requireLocal && !facts.local) return "refused: not local";
  if (policy.zeroRetention && facts.retainsData) return "refused: retains data";
  return "allowed";
}
// #endregion policy

// #region canary
/** The same user always lands in the same bucket, so their answers do not flip. */
export function bucketOf(tenantId: string, userId: string): number {
  const owner = JSON.stringify([tenantId, userId]);
  return (
    Number.parseInt(
      createHash("sha256").update(owner).digest("hex").slice(0, 8),
      16,
    ) % 100
  );
}

export class Canary {
  readonly weight: number;
  readonly maxConsecutiveErrors: number;
  consecutiveErrors = 0;
  tripped = false;

  constructor(weight: number, maxConsecutiveErrors: number) {
    this.weight = weight;
    this.maxConsecutiveErrors = maxConsecutiveErrors;
  }

  route(bucket: number): "canary" | "primary" {
    return !this.tripped && bucket < this.weight ? "canary" : "primary";
  }

  record(ok: boolean): void {
    this.consecutiveErrors = ok ? 0 : this.consecutiveErrors + 1;
    if (this.consecutiveErrors >= this.maxConsecutiveErrors)
      this.tripped = true;
  }
}
// #endregion canary

// #region gate
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Promote only on a real gain that does not cost any critical case. */
export function migrationGate(
  baseline: number[],
  candidate: number[],
  critical: number[],
  minGain: number,
) {
  const gain = mean(candidate) - mean(baseline);
  const worse = baseline.flatMap((b, i) =>
    (candidate[i] ?? 0) < b ? [i] : [],
  );
  const criticalWorse = worse.filter((i) => critical.includes(i));
  const promote = gain >= minGain && criticalWorse.length === 0;
  return { gain, worse, criticalWorse, promote };
}
// #endregion gate

// #region burn
/** How fast the error budget burns: 1.0 spends exactly the budget over the SLO period. */
export const burnRate = (errors: number, total: number, slo: number) =>
  errors / total / (1 - slo);

/** Page only when both the long window and the short window burn fast enough. */
export function shouldPage(
  long: [number, number],
  short: [number, number],
  slo: number,
  threshold: number,
) {
  const l = burnRate(long[0], long[1], slo);
  const s = burnRate(short[0], short[1], slo);
  return { long: l, short: s, page: l >= threshold && s >= threshold };
}
// #endregion burn

const f2 = (n: number) => n.toFixed(2);

function main(): void {
  console.log("1. Quota: reserve, then settle or refund");
  const quota = new Quota(5000);
  const calls: Array<[string, number, () => number]> = [
    ["chat", 1200, () => 900],
    [
      "agent step",
      1200,
      () => {
        throw new Error("provider timeout");
      },
    ],
    ["digest", 4500, () => 4100],
    ["chat", 1200, () => 1350],
  ];
  let providerCalls = 0;
  for (const [what, estimate, provider] of calls) {
    const outcome = guardedCall(quota, estimate, () => {
      providerCalls++;
      return provider();
    });
    console.log(
      `   ${what.padEnd(10)} estimate ${String(estimate).padStart(4)} -> ${outcome}; used ${quota.used}/${quota.limit}`,
    );
  }
  console.log(`   provider calls: ${providerCalls} of ${calls.length}`);

  console.log("\n2. Policy: stored facts, not names");
  const providers = new Map<string, ProviderFacts>([
    ["ollama_local", { local: true, retainsData: false }],
    ["local-gpu-proxy", { local: false, retainsData: false }],
    ["hosted_eu", { local: false, retainsData: true }],
  ]);
  const tenants: Array<[string, TenantPolicy]> = [
    [
      "kestrel",
      {
        allowed: ["ollama_local", "local-gpu-proxy", "hosted_eu"],
        requireLocal: false,
        zeroRetention: true,
      },
    ],
    [
      "osprey",
      {
        allowed: ["ollama_local", "local-gpu-proxy"],
        requireLocal: true,
        zeroRetention: true,
      },
    ],
  ];
  for (const [tenant, policy] of tenants) {
    for (const name of ["ollama_local", "local-gpu-proxy", "hosted_eu"]) {
      console.log(
        `   ${tenant.padEnd(7)} -> ${name.padEnd(15)} ${routeAllowed(policy, name, providers)}`,
      );
    }
  }

  console.log("\n3. Canary: a stable 10% of users, and a breaker");
  const canary = new Canary(10, 3);
  const users = Array.from(
    { length: 1000 },
    (_, i) => `user-${String(i).padStart(3, "0")}`,
  );
  const share = () =>
    users.filter((u) => canary.route(bucketOf("kestrel", u)) === "canary")
      .length;
  console.log(`   users on the canary: ${share()} of ${users.length}`);
  console.log(
    `   user-007 bucket ${bucketOf("kestrel", "user-007")}, again ${bucketOf("kestrel", "user-007")}: ${canary.route(bucketOf("kestrel", "user-007"))}`,
  );
  const results = [true, false, true, false, false, false];
  results.forEach((ok, i) => {
    canary.record(ok);
    console.log(
      `   canary call ${i + 1}: ${ok ? "ok  " : "fail"} consecutive errors ${canary.consecutiveErrors} tripped ${canary.tripped}`,
    );
  });
  console.log(`   users on the canary after the trip: ${share()}`);

  console.log("\n4. Migration gate: the mean and the cases");
  const baseline = [0.9, 0.8, 0.7, 0.9, 0.6, 0.95, 0.75, 0.8, 0.9, 0.7];
  const candidates: Array<[string, number[]]> = [
    ["candidate A", [0.95, 0.85, 0.8, 0.9, 0.7, 0.75, 0.85, 0.85, 0.95, 0.8]],
    ["candidate B", [0.92, 0.82, 0.78, 0.88, 0.66, 0.95, 0.8, 0.84, 0.9, 0.74]],
  ];
  const critical = [5]; // case 6: the outage runbook question
  console.log(`   baseline mean ${f2(mean(baseline))}; critical case: 6`);
  for (const [name, scores] of candidates) {
    const g = migrationGate(baseline, scores, critical, 0.02);
    const worse = g.worse.map((i) => i + 1).join(", ") || "none";
    console.log(
      `   ${name}: mean ${f2(mean(scores))} gain ${g.gain >= 0 ? "+" : ""}${f2(g.gain)} worse on: ${worse} -> ${g.promote ? "promote" : "hold"}`,
    );
  }

  console.log("\n5. SLO 99.5%: page on burn rate, two windows");
  const slo = 0.995;
  const checks: Array<[string, [number, number], [number, number], number]> = [
    ["1 h / 5 min at 14.4", [120, 2000], [15, 160], 14.4],
    ["6 h / 30 min at 6", [400, 12000], [70, 1000], 6],
    ["after the fix, 1 h / 5 min", [310, 2000], [0, 170], 14.4],
  ];
  for (const [name, long, short, threshold] of checks) {
    const r = shouldPage(long, short, slo, threshold);
    console.log(
      `   ${name.padEnd(27)} long ${f2(r.long).padStart(5)} short ${f2(r.short).padStart(5)} -> ${r.page ? "PAGE" : "no page"}`,
    );
  }
}

const entry = process.argv[1];
if (
  entry &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
