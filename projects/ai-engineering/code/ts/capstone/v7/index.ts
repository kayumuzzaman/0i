/**
 * Lore Capstone v7 = v6 + operation of the cumulative service.
 *
 * Before every provider call the service checks the tenant's provider policy and its
 * token quota, and sends a share of the users to a canary model with a breaker. It also
 * adds an eval gate for migrations, SLO checks, feedback, stored settings for flags and
 * shadow mode, and a retention receipt that is measured, not asserted.
 *
 * `ops:admin` is a scope for the people who run the service, not for a tenant's
 * administrator: its routes change every tenant.
 */
import { createHash } from "node:crypto";
import {
  ACCESS,
  AccessDeniedError,
  type AppOptions,
  createApp as createV6App,
  createService as createV6Service,
  HeldBackError,
  hardenedOf,
  jsonBody,
  type LoreService,
  type LoreSession,
  ownerKey,
  type ProviderRequest,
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

/** What the operator knows about a provider. Its name proves nothing. */
export interface ProviderFacts {
  /** Runs on our own machines, so no text leaves them. */
  local: boolean;
  /** Keeps prompts or trains on them. */
  retainsData: boolean;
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

/** A rough count before the call; the provider reports the real one after it. */
const estimateTokens = (request: ProviderRequest): number =>
  Math.ceil(request.messages.reduce((sum, m) => sum + m.content.length, 0) / 4);

/** The same user always gets the same number, so a user does not switch models. */
const bucketOf = (session: LoreSession): number =>
  Number.parseInt(
    createHash("sha256")
      .update(ownerKey(session.tenantId, session.userId))
      .digest("hex")
      .slice(0, 8),
    16,
  );

export class LoreOperatingCore {
  readonly providers = new Map<string, ProviderFacts>([
    ["ollama_local", { local: true, retainsData: false }],
  ]);
  /** The provider that this service calls. */
  provider = "ollama_local";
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

  /** Put the real count in place of the estimate, or take the estimate back. */
  settleUsage(tenantId: string, difference: number): void {
    const used = this.tenantTokens.get(tenantId) ?? 0;
    this.tenantTokens.set(tenantId, used + difference);
  }

  validateRouting(tenantId: string, provider: string): RoutingValidation {
    const config = this.tenantConfigs.get(tenantId);
    if (!config)
      return { routeApproved: false, reason: `Unknown tenant: ${tenantId}` };
    if (!config.allowedProviders.includes(provider)) {
      return {
        routeApproved: false,
        reason: `Provider ${provider} not in tenant allowed whitelist [${config.allowedProviders.join(", ")}]`,
      };
    }
    const facts = this.providers.get(provider);
    if (!facts)
      return { routeApproved: false, reason: `Unknown provider: ${provider}` };
    if (config.requireLocalInference && !facts.local) {
      return {
        routeApproved: false,
        reason: `Tenant requires local/on-prem inference; hosted provider ${provider} rejected`,
      };
    }
    if (config.zeroRetention && facts.retainsData) {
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
      // No scores is no evidence, whatever the two averages say.
      canPromote:
        baseline.length > 0 && candidate.length > 0 && delta >= minDelta,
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

const isTenantConfig = (
  body: Partial<TenantQuotaConfig>,
): body is TenantQuotaConfig =>
  Boolean(body.tenantId) &&
  typeof body.monthlyTokenQuota === "number" &&
  typeof body.tokenRatePer1kUsd === "number" &&
  Array.isArray(body.allowedProviders) &&
  typeof body.requireLocalInference === "boolean" &&
  typeof body.zeroRetention === "boolean";

const isCanaryConfig = (body: Partial<CanaryConfig>): body is CanaryConfig =>
  Boolean(body.primaryModel && body.canaryModel) &&
  typeof body.canaryWeightPercent === "number" &&
  typeof body.maxConsecutiveErrors === "number";

export const opsOf = (service: LoreService): LoreOperatingCore =>
  service.state.ops as LoreOperatingCore;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV6Service(options);
  service.capabilities.push(...V7_CAPABILITIES);
  service.scopes.push("ops:read", "ops:admin");
  const ops = new LoreOperatingCore();
  service.state.ops = ops;

  const complete = service.complete.bind(service);
  service.complete = async (request, caller) => {
    const { tenantId } = request;
    const policy = ops.validateRouting(tenantId, ops.provider);
    if (!policy.routeApproved) {
      throw new AccessDeniedError(403, policy.reason ?? "provider refused");
    }
    // Reserve before the call: two calls at once must not both take the last tokens.
    const estimate = estimateTokens(request);
    if (!ops.recordUsage(tenantId, estimate).allowed) {
      throw new AccessDeniedError(429, "monthly token quota exceeded");
    }
    // The canary takes a share of the calls that ask for the primary model.
    const canary = ops.canaryConfig;
    const model =
      caller && canary?.primaryModel === request.model
        ? ops.routeModel(bucketOf(caller))
        : request.model;
    const onCanary = model !== request.model;
    try {
      const response = await complete({ ...request, model }, caller);
      const { inputTokens, outputTokens } = response.usage;
      ops.settleUsage(tenantId, inputTokens + outputTokens - estimate);
      if (onCanary) ops.recordCanaryResult(true);
      return response;
    } catch (error) {
      // A held-back reply says what it cost; a failed call cost nothing.
      const used =
        error instanceof HeldBackError
          ? error.usage.inputTokens + error.usage.outputTokens
          : 0;
      ops.settleUsage(tenantId, used - estimate);
      // A refused text says nothing about the canary model.
      if (onCanary && !(error instanceof AccessDeniedError)) {
        ops.recordCanaryResult(false);
      }
      throw error;
    }
  };
  return service;
}

export function createApp(
  options: AppOptions = { service: createService() },
): HonoApp {
  return createV6App({
    service: options.service,
    extend(app, svc) {
      app.post("/ops/tenant", requireScope(svc, "ops:admin"), async (c) => {
        const config = await jsonBody<Partial<TenantQuotaConfig>>(c);
        if (!isTenantConfig(config))
          return c.json({ error: "incomplete tenant configuration" }, 400);
        opsOf(svc).configureTenant(config);
        return c.json({ configured: config.tenantId }, 201);
      });

      app.post("/ops/usage", requireScope(svc, "ops:read"), async (c) => {
        const body = await jsonBody<{ tenantId?: string; tokens?: number }>(c);
        const session = c.get("session");
        const tenantId = body.tenantId ?? session.tenantId;
        try {
          svc.assertTenant(session, tenantId);
        } catch (error) {
          return c.json({ error: (error as Error).message }, 403);
        }
        const tokens = body.tokens ?? 0;
        // A negative number would hand the tenant its quota back.
        if (!Number.isInteger(tokens) || tokens < 0) {
          return c.json(
            { error: "tokens must be a whole number, 0 or more" },
            400,
          );
        }
        // With 0 tokens a caller only looks. Adding some uses up the tenant's quota.
        if (tokens > 0 && !session.scopes.includes("ops:admin"))
          return c.json({ error: "Missing required scope: ops:admin" }, 403);
        if (!opsOf(svc).tenantConfigs.has(tenantId))
          return c.json({ error: `Unknown tenant: ${tenantId}` }, 404);
        return c.json(opsOf(svc).recordUsage(tenantId, tokens));
      });

      app.post("/ops/route", requireScope(svc, "ops:read"), async (c) => {
        const body = await jsonBody<{
          tenantId?: string;
          provider?: string;
        }>(c);
        const session = c.get("session");
        const tenantId = body.tenantId ?? session.tenantId;
        try {
          svc.assertTenant(session, tenantId);
        } catch (error) {
          return c.json({ error: (error as Error).message }, 403);
        }
        return c.json(
          opsOf(svc).validateRouting(tenantId, body.provider ?? ""),
        );
      });

      app.get(
        "/ops/retention-receipt",
        requireScope(svc, "ops:read"),
        async (c) => {
          const session = c.get("session");
          const tenantId = c.req.query("tenantId") ?? session.tenantId;
          if (tenantId !== session.tenantId) {
            return c.json({ error: ACCESS.denied }, 403);
          }
          const ops = opsOf(svc);
          const provider = c.req.query("provider") ?? ops.provider;
          const validation = ops.validateRouting(tenantId, provider);
          const retained = ops.providers.get(provider)?.retainsData ?? true;
          // A receipt is only truthful if the erasure stores also hold no copy of the
          // user's data and no shadow/feedback path keeps a raw copy.
          const owner = ownerKey(session.tenantId, session.userId);
          const userCopies = Object.values(
            hardenedOf(svc).copiesOf(owner),
          ).reduce((sum, n) => sum + n, 0);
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
        const config = await jsonBody<Partial<CanaryConfig>>(c);
        if (!isCanaryConfig(config))
          return c.json({ error: "incomplete canary configuration" }, 400);
        opsOf(svc).configureCanary(config);
        return c.json({ circuitBreakerTripped: false });
      });

      app.post(
        "/ops/canary/result",
        requireScope(svc, "ops:admin"),
        async (c) => {
          const body = await jsonBody<{ success?: boolean }>(c);
          return c.json(opsOf(svc).recordCanaryResult(body.success === true));
        },
      );

      app.post("/ops/migrate", requireScope(svc, "ops:admin"), async (c) => {
        const body = await jsonBody<{
          baseline?: number[];
          candidate?: number[];
          minDelta?: number;
        }>(c);
        return c.json(
          opsOf(svc).evaluateMigrationGate(
            body.baseline ?? [],
            body.candidate ?? [],
            body.minDelta ?? 0,
          ),
        );
      });

      app.post("/ops/slo", requireScope(svc, "ops:read"), async (c) => {
        const body = await jsonBody<{
          latencies?: number[];
          errors?: number;
          total?: number;
          p95TargetMs?: number;
          maxErrorRate?: number;
        }>(c);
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
        const body = await jsonBody<{ name?: string; enabled?: boolean }>(c);
        if (!body.name) return c.json({ error: "name is required" }, 400);
        opsOf(svc).setFlag(body.name, body.enabled === true);
        return c.json({ name: body.name, enabled: opsOf(svc).flag(body.name) });
      });

      app.post("/ops/feedback", requireScope(svc, "ops:read"), async (c) => {
        const body = await jsonBody<{ caseId?: string; rating?: number }>(c);
        if (!body.caseId || typeof body.rating !== "number") {
          return c.json({ error: "caseId and rating are required" }, 400);
        }
        const session = c.get("session");
        const rawStored = opsOf(svc).recordFeedback(
          session.tenantId,
          body.caseId,
          body.rating,
        );
        const own = opsOf(svc).feedback.filter(
          (f) => f.tenantId === session.tenantId,
        );
        return c.json({ rawStored, entries: own.length });
      });

      app.post("/ops/shadow", requireScope(svc, "ops:admin"), async (c) => {
        const body = await jsonBody<{ enabled?: boolean; model?: string }>(c);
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
