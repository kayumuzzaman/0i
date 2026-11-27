/**
 * Lore Capstone v7 = v6 + operation of the cumulative service.
 *
 * Adds tenant quotas and data policy enforcement, canary routing with a breaker,
 * eval-gated migration, SLO checks, a feedback loop, shadow mode, flags and a
 * zero-retention receipt whose value is derived from routing and from the erasure
 * stores rather than asserted.
 */
import { createHash } from "node:crypto";
import {
  ACCESS,
  type AppOptions,
  createApp as createV6App,
  createService as createV6Service,
  hardenedOf,
  type LoreService,
  requireScope,
  type ServiceOptions,
} from "../v6/index.ts";

export * from "../v6/index.ts";

export const VERSION = "v7" as const;
export const V7_CAPABILITIES = [
  "ops.quotas-and-policies",
  "ops.canary-and-flags",
  "ops.shadow-and-feedback",
  "ops.zero-retention-receipts",
] as const;

export interface TenantQuotaConfig {
  tenantId: string;
  monthlyTokenQuota: number;
  tokenRatePer1kUsd: number;
  allowedProviders: string[];
  requireLocalInference: boolean;
  zeroRetention: boolean;
}

export interface UsageRecord {
  allowed: boolean;
  tokensUsed: number;
  remainingTokens: number;
  totalCostUsd: number;
}

export interface RoutingValidation {
  routeApproved: boolean;
  reason?: string;
}

export interface CanaryConfig {
  primaryModel: string;
  canaryModel: string;
  canaryWeightPercent: number;
  maxConsecutiveErrors: number;
}

export interface MigrationGateResult {
  canPromote: boolean;
  baselineAvg: number;
  candidateAvg: number;
  delta: number;
}

export interface SloEvaluationResult {
  meetsSlo: boolean;
  p95LatencyMs: number;
  errorRate: number;
  actionRequired?: string;
}

export interface RetentionReceipt {
  tenantId: string;
  provider: string;
  advertisedRetention: boolean;
  routeApproved: boolean;
  shadowEnabled: boolean;
  feedbackStoresRawText: boolean;
  verifiedZeroCopies: boolean;
}

export class LoreOperatingCore {
  readonly tenantConfigs = new Map<string, TenantQuotaConfig>();
  readonly tenantTokens = new Map<string, number>();
  readonly feedback: Array<{
    tenantId: string;
    caseId: string;
    rating: number;
  }> = [];
  readonly flags = new Map<string, boolean>();
  canaryConfig: CanaryConfig | null = null;
  shadow: { enabled: boolean; model: string } | null = null;
  consecutiveCanaryErrors = 0;
  isCircuitBreakerTripped = false;

  configureTenant(config: TenantQuotaConfig): void {
    this.tenantConfigs.set(config.tenantId, { ...config });
    if (!this.tenantTokens.has(config.tenantId))
      this.tenantTokens.set(config.tenantId, 0);
  }

  recordUsage(tenantId: string, tokens: number): UsageRecord {
    const config = this.tenantConfigs.get(tenantId);
    if (!config) throw new Error(`Unknown tenant: ${tenantId}`);
    const used = this.tenantTokens.get(tenantId) ?? 0;
    const cost = (n: number) =>
      Number(((n / 1000) * config.tokenRatePer1kUsd).toFixed(4));
    if (used + tokens > config.monthlyTokenQuota) {
      return {
        allowed: false,
        tokensUsed: used,
        remainingTokens: Math.max(0, config.monthlyTokenQuota - used),
        totalCostUsd: cost(used),
      };
    }
    const total = used + tokens;
    this.tenantTokens.set(tenantId, total);
    return {
      allowed: true,
      tokensUsed: total,
      remainingTokens: config.monthlyTokenQuota - total,
      totalCostUsd: cost(total),
    };
  }

  validateRouting(
    tenantId: string,
    provider: string,
    providerRetainsData = false,
  ): RoutingValidation {
    const config = this.tenantConfigs.get(tenantId);
    if (!config)
      return { routeApproved: false, reason: `Unknown tenant: ${tenantId}` };
    if (!config.allowedProviders.includes(provider)) {
      return {
        routeApproved: false,
        reason: `Provider ${provider} not in tenant allowed whitelist [${config.allowedProviders.join(", ")}]`,
      };
    }
    if (config.requireLocalInference && provider.includes("cloud")) {
      return {
        routeApproved: false,
        reason: `Tenant requires local/on-prem inference; cloud provider ${provider} rejected`,
      };
    }
    if (config.zeroRetention && providerRetainsData) {
      return {
        routeApproved: false,
        reason: `Tenant requires zero data retention (no training use); provider ${provider} retains data`,
      };
    }
    return { routeApproved: true };
  }

  configureCanary(config: CanaryConfig): void {
    this.canaryConfig = { ...config };
    this.consecutiveCanaryErrors = 0;
    this.isCircuitBreakerTripped = false;
  }

  routeModel(routingHash: number): string {
    if (!this.canaryConfig) return "default";
    if (this.isCircuitBreakerTripped) return this.canaryConfig.primaryModel;
    return Math.abs(routingHash) % 100 < this.canaryConfig.canaryWeightPercent
      ? this.canaryConfig.canaryModel
      : this.canaryConfig.primaryModel;
  }

  recordCanaryResult(success: boolean): {
    circuitBreakerTripped: boolean;
    activeModel: string;
  } {
    if (!this.canaryConfig)
      return { circuitBreakerTripped: false, activeModel: "default" };
    if (success) this.consecutiveCanaryErrors = 0;
    else {
      this.consecutiveCanaryErrors++;
      if (
        this.consecutiveCanaryErrors >= this.canaryConfig.maxConsecutiveErrors
      ) {
        this.isCircuitBreakerTripped = true;
      }
    }
    return {
      circuitBreakerTripped: this.isCircuitBreakerTripped,
      activeModel: this.isCircuitBreakerTripped
        ? this.canaryConfig.primaryModel
        : this.canaryConfig.canaryModel,
    };
  }

  evaluateMigrationGate(
    baseline: number[],
    candidate: number[],
    minDelta: number,
  ): MigrationGateResult {
    const mean = (xs: number[]) =>
      xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    const baselineAvg = mean(baseline);
    const candidateAvg = mean(candidate);
    const delta = candidateAvg - baselineAvg;
    return {
      canPromote: delta >= minDelta,
      baselineAvg: Number(baselineAvg.toFixed(4)),
      candidateAvg: Number(candidateAvg.toFixed(4)),
      delta: Number(delta.toFixed(4)),
    };
  }

  evaluateSloCompliance(
    latencies: number[],
    errors: number,
    total: number,
    p95Target: number,
    maxErrorRate: number,
  ): SloEvaluationResult {
    if (latencies.length === 0 || total === 0) {
      return { meetsSlo: true, p95LatencyMs: 0, errorRate: 0 };
    }
    const sorted = [...latencies].sort((a, b) => a - b);
    const index = Math.min(
      Math.max(Math.ceil(0.95 * sorted.length) - 1, 0),
      sorted.length - 1,
    );
    const p95LatencyMs = sorted[index] as number;
    const errorRate = errors / total;
    const meetsLatency = p95LatencyMs <= p95Target;
    const meetsError = errorRate <= maxErrorRate;
    let actionRequired: string | undefined;
    if (!meetsLatency && !meetsError) {
      actionRequired = "TRIGGER_ONCALL_CRITICAL_LATENCY_AND_ERROR_SPIKE";
    } else if (!meetsLatency) {
      actionRequired = "TRIGGER_AUTOSCALE_CAPACITY";
    } else if (!meetsError) {
      actionRequired = "TRIGGER_INCIDENT_INVESTIGATION_ERROR_RATE";
    }
    return {
      meetsSlo: meetsLatency && meetsError,
      p95LatencyMs,
      errorRate: Number(errorRate.toFixed(4)),
      actionRequired,
    };
  }

  setFlag(name: string, enabled: boolean): void {
    this.flags.set(name, enabled);
  }

  flag(name: string): boolean {
    return this.flags.get(name) === true;
  }

  recordFeedback(tenantId: string, caseId: string, rating: number): boolean {
    const config = this.tenantConfigs.get(tenantId);
    if (config?.zeroRetention) {
      // Only a pseudonymous case id and a numeric rating are retained; no prompt text.
      this.feedback.push({
        tenantId,
        caseId: createHash("sha256").update(caseId).digest("hex").slice(0, 16),
        rating,
      });
      return false;
    }
    this.feedback.push({ tenantId, caseId, rating });
    return true;
  }
}

export const opsOf = (service: LoreService): LoreOperatingCore =>
  service.state.ops as LoreOperatingCore;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV6Service(options);
  service.capabilities.push(...V7_CAPABILITIES);
  service.scopes.push("ops:read", "ops:admin");
  service.state.ops = new LoreOperatingCore();
  return service;
}

export function createApp(
  options: AppOptions = { service: createService() },
): HonoApp {
  return createV6App({
    service: options.service,
    extend(app, svc) {
      app.post("/ops/tenant", requireScope(svc, "ops:admin"), async (c) => {
        const config = await c.req.json<TenantQuotaConfig>();
        if (!config.tenantId)
          return c.json({ error: "tenantId is required" }, 400);
        opsOf(svc).configureTenant(config);
        return c.json({ configured: config.tenantId }, 201);
      });

      app.post("/ops/usage", requireScope(svc, "ops:read"), async (c) => {
        const body = await c.req.json<{ tenantId?: string; tokens?: number }>();
        const session = c.get("session");
        const tenantId = body.tenantId ?? session.tenantId;
        try {
          svc.assertTenant(session, tenantId);
        } catch (error) {
          return c.json({ error: (error as Error).message }, 403);
        }
        return c.json(opsOf(svc).recordUsage(tenantId, body.tokens ?? 0));
      });

      app.post("/ops/route", requireScope(svc, "ops:read"), async (c) => {
        const body = await c.req.json<{
          tenantId?: string;
          provider?: string;
          retained?: boolean;
        }>();
        const session = c.get("session");
        const tenantId = body.tenantId ?? session.tenantId;
        try {
          svc.assertTenant(session, tenantId);
        } catch (error) {
          return c.json({ error: (error as Error).message }, 403);
        }
        return c.json(
          opsOf(svc).validateRouting(
            tenantId,
            body.provider ?? "",
            body.retained ?? false,
          ),
        );
      });

      app.get(
        "/ops/retention-receipt",
        requireScope(svc, "ops:read"),
        async (c) => {
          const session = c.get("session");
          const tenantId = c.req.query("tenantId") ?? session.tenantId;
          const provider = c.req.query("provider") ?? "ollama_local";
          if (tenantId !== session.tenantId) {
            return c.json({ error: ACCESS.denied }, 403);
          }
          const ops = opsOf(svc);
          const retained = c.req.query("retained") === "true";
          const validation = ops.validateRouting(tenantId, provider, retained);
          // A receipt is only truthful if the erasure stores also hold no copy of the
          // user's data and no shadow/feedback path keeps a raw copy.
          const core = hardenedOf(svc);
          const userCopies =
            core.appCache.copiesForUser(session.userId) +
            core.gatewayCache.copiesForUser(session.userId) +
            (core.postgresUsers.has(session.userId) ? 1 : 0) +
            [...core.vectorChunks.values()].filter(
              (x) => x.ownerId === session.userId,
            ).length;
          return c.json({
            tenantId,
            provider,
            advertisedRetention: retained,
            routeApproved: validation.routeApproved,
            reason: validation.reason ?? null,
            shadowEnabled: ops.shadow?.enabled ?? false,
            feedbackStoresRawText: ops.tenantConfigs.get(tenantId)
              ?.zeroRetention
              ? ops.feedback.some(
                  (f) =>
                    f.tenantId === tenantId && !/^[0-9a-f]{16}$/.test(f.caseId),
                )
              : ops.feedback.some((f) => f.tenantId === tenantId),
            verifiedZeroCopies:
              userCopies === 0 && validation.routeApproved && !retained,
            userCopies,
          });
        },
      );

      app.post("/ops/canary", requireScope(svc, "ops:admin"), async (c) => {
        const config = await c.req.json<CanaryConfig>();
        opsOf(svc).configureCanary(config);
        return c.json({ circuitBreakerTripped: false });
      });

      app.post(
        "/ops/canary/result",
        requireScope(svc, "ops:admin"),
        async (c) => {
          const body = await c.req.json<{ success?: boolean }>();
          return c.json(opsOf(svc).recordCanaryResult(body.success === true));
        },
      );

      app.post("/ops/migrate", requireScope(svc, "ops:admin"), async (c) => {
        const body = await c.req.json<{
          baseline?: number[];
          candidate?: number[];
          minDelta?: number;
        }>();
        return c.json(
          opsOf(svc).evaluateMigrationGate(
            body.baseline ?? [],
            body.candidate ?? [],
            body.minDelta ?? 0,
          ),
        );
      });

      app.post("/ops/slo", requireScope(svc, "ops:read"), async (c) => {
        const body = await c.req.json<{
          latencies?: number[];
          errors?: number;
          total?: number;
          p95TargetMs?: number;
          maxErrorRate?: number;
        }>();
        return c.json(
          opsOf(svc).evaluateSloCompliance(
            body.latencies ?? [],
            body.errors ?? 0,
            body.total ?? 0,
            body.p95TargetMs ?? 0,
            body.maxErrorRate ?? 1,
          ),
        );
      });

      app.post("/ops/flag", requireScope(svc, "ops:admin"), async (c) => {
        const body = await c.req.json<{ name?: string; enabled?: boolean }>();
        if (!body.name) return c.json({ error: "name is required" }, 400);
        opsOf(svc).setFlag(body.name, body.enabled === true);
        return c.json({ name: body.name, enabled: opsOf(svc).flag(body.name) });
      });

      app.post("/ops/feedback", requireScope(svc, "ops:read"), async (c) => {
        const body = await c.req.json<{ caseId?: string; rating?: number }>();
        if (!body.caseId || typeof body.rating !== "number") {
          return c.json({ error: "caseId and rating are required" }, 400);
        }
        const session = c.get("session");
        const rawStored = opsOf(svc).recordFeedback(
          session.tenantId,
          body.caseId,
          body.rating,
        );
        return c.json({ rawStored, entries: opsOf(svc).feedback.length });
      });

      app.post("/ops/shadow", requireScope(svc, "ops:admin"), async (c) => {
        const body = await c.req.json<{ enabled?: boolean; model?: string }>();
        opsOf(svc).shadow = {
          enabled: body.enabled === true,
          model: body.model ?? "shadow-candidate",
        };
        return c.json(opsOf(svc).shadow);
      });

      options.extend?.(app, svc);
    },
  });
}

type HonoApp = ReturnType<typeof createV6App>;
