/**
 * Chapter 43 Example: Lore Operations (Capstone v7 Operations Core)
 * Demonstrates multi-tenancy, quotas, data locality routing, canary rollouts, and migration eval gates.
 */

export interface TenantQuota {
  tenantId: string;
  monthlyQuota: number;
  tokenRatePer1k: number;
  allowedProviders: string[];
  requireLocal: boolean;
}

export class LoreOperationsExample {
  /** Whether a provider runs on our own machines. Its name proves nothing. */
  private localFlags = new Map<string, boolean>();
  private quotas = new Map<string, TenantQuota>();
  private usage = new Map<string, number>();

  registerProvider(name: string, local: boolean): void {
    this.localFlags.set(name, local);
  }

  configureTenant(q: TenantQuota): void {
    this.quotas.set(q.tenantId, q);
    if (!this.usage.has(q.tenantId)) {
      this.usage.set(q.tenantId, 0);
    }
  }

  recordUsage(tenantId: string, tokens: number): boolean {
    const q = this.quotas.get(tenantId);
    if (!q) return false;
    const current = this.usage.get(tenantId) ?? 0;
    if (current + tokens > q.monthlyQuota) {
      console.log(
        `[Quota] ${tenantId}: request ${tokens} tokens rejected (quota exceeded)`,
      );
      return false;
    }
    const updated = current + tokens;
    this.usage.set(tenantId, updated);
    const cost = ((updated / 1000) * q.tokenRatePer1k).toFixed(4);
    const remaining = q.monthlyQuota - updated;
    console.log(
      `[Quota] ${tenantId}: used=${updated} remaining=${remaining} cost=$${cost} allowed=true`,
    );
    return true;
  }

  checkPolicy(tenantId: string, provider: string): boolean {
    const q = this.quotas.get(tenantId);
    if (!q) return false;

    if (!q.allowedProviders.includes(provider)) {
      console.log(
        `[Policy] ${tenantId} -> ${provider}: approved=false (unlisted provider)`,
      );
      return false;
    }

    if (q.requireLocal && !this.localFlags.get(provider)) {
      console.log(
        `[Policy] ${tenantId} -> ${provider}: approved=false (not a local provider)`,
      );
      return false;
    }

    console.log(`[Policy] ${tenantId} -> ${provider}: approved=true`);
    return true;
  }
}

export function runDemo(): string {
  const lines: string[] = [];

  const ops = new LoreOperationsExample();
  ops.registerProvider("ollama_local", true);
  ops.registerProvider("mistral_eu", false);
  ops.registerProvider("public_cloud_us", false);

  // 1. Quota & Cost Attribution
  ops.configureTenant({
    tenantId: "tenant_finance",
    monthlyQuota: 5000,
    tokenRatePer1k: 0.002,
    allowedProviders: ["ollama_local", "mistral_eu"],
    requireLocal: true,
  });

  const origLog = console.log;
  console.log = (m: string) => {
    lines.push(m);
    origLog(m);
  };

  ops.recordUsage("tenant_finance", 2000);
  ops.recordUsage("tenant_finance", 4000);

  // 2. Data Locality Policy
  ops.configureTenant({
    tenantId: "tenant_eu_gov",
    monthlyQuota: 10000,
    tokenRatePer1k: 0.0015,
    allowedProviders: ["ollama_local", "public_cloud_us"],
    requireLocal: true,
  });

  ops.checkPolicy("tenant_eu_gov", "ollama_local");
  ops.checkPolicy("tenant_eu_gov", "public_cloud_us");
  ops.checkPolicy("tenant_finance", "mistral_eu");

  console.log = origLog;

  // 3. Canary & Circuit Breaker
  let errors = 0;
  const maxErrors = 3;
  const tripped = () => errors >= maxErrors;
  const canaryWeight = 20;
  const primaryModel = "llama-3.1-8b";
  const canaryModel = "llama-3.2-canary";

  function route(hash: number): string {
    if (tripped()) return primaryModel;
    return hash % 100 < canaryWeight ? canaryModel : primaryModel;
  }

  const log = (msg: string) => {
    lines.push(msg);
    origLog(msg);
  };

  log(`[Canary Route] hash=15 -> model=${route(15)}`);
  log(`[Canary Route] hash=60 -> model=${route(60)}`);

  while (!tripped()) {
    errors++;
    const rollback = tripped() ? ` (rolled back to ${primaryModel})` : "";
    log(
      `[Circuit Breaker] Error ${errors} recorded. Tripped: ${tripped()}${rollback}`,
    );
  }

  log(`[Canary Route] hash=15 -> model=${route(15)}`);

  // 4. Model Migration Eval Gate
  const baselineAvg = 0.83;
  const candidateAvg = 0.89;
  const minDelta = 0.05;
  const delta = candidateAvg - baselineAvg;
  log(
    `[Migration Gate] baseline=${baselineAvg.toFixed(4)} candidate=${candidateAvg.toFixed(4)} delta=${delta < 0 ? "" : "+"}${delta.toFixed(4)} approved=${delta >= minDelta}`,
  );

  return lines.join("\n");
}

export function main(): void {
  runDemo();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
