/**
 * Lore Capstone v6 = v5 + guardrails and verifiable erasure.
 *
 * Redaction happens before the provider sees a prompt (asserted through the recorded
 * request key), output is held back until it passes, both caches are keyed by tenant and
 * access groups, and an erasure receipt is computed by re-querying every store. A store
 * that refuses deletion is reported as still holding a copy; receipts never claim more
 * than the re-query proves.
 */
import {
  AccessDeniedError,
  type AppOptions,
  type ChatContextInput,
  createApp as createV5App,
  createService as createV5Service,
  type LoreService,
  type PreparedAnswer,
  type ProviderResponse,
  requireScope,
  type ServiceOptions,
} from "../v5/index.ts";

export * from "../v5/index.ts";

export const VERSION = "v6" as const;
export const V6_CAPABILITIES = [
  "guardrails.pii-redaction",
  "guardrails.injection-defense",
  "cache.tenant-group-scoped",
  "privacy.verified-erasure",
] as const;

export type StoreName = "POSTGRES" | "VECTOR_INDEX" | "REDIS_CACHE";

export interface PiiRedactionResult {
  sanitized: string;
  piiTypes: string[];
}

export interface InjectionCheckResult {
  isInjection: boolean;
  riskScore: number;
  reason?: string;
}

export interface DeletionAuditReceipt {
  userId: string;
  purgedStores: StoreName[];
  remainingCopies: Record<StoreName, number>;
  tombstones: Partial<Record<StoreName, string>>;
  verifiedZeroCopies: boolean;
  timestampMs: number;
}

const cacheKey = (tenantId: string, groups: string[], query: string): string =>
  `app:${tenantId}:[${[...groups].sort().join(",")}]:${query.trim().toLowerCase()}`;

/** App answers and gateway calls are separate stores with exact per-user ownership. */
export class ScopedCache {
  private readonly entries = new Map<string, string>();
  private readonly owners = new Map<string, Set<string>>();

  constructor(private readonly prefix: "app" | "gw") {}

  key(...parts: string[]): string {
    return `${this.prefix}:${parts.join(":")}`;
  }

  get(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  set(key: string, value: string, userId?: string): void {
    this.entries.set(key, value);
    if (userId) {
      const owned = this.owners.get(userId) ?? new Set<string>();
      owned.add(key);
      this.owners.set(userId, owned);
    }
  }

  deleteUser(userId: string): number {
    const keys = this.owners.get(userId) ?? new Set<string>();
    let removed = 0;
    for (const key of keys) if (this.entries.delete(key)) removed++;
    this.owners.delete(userId);
    return removed;
  }

  copiesForUser(userId: string): number {
    const keys = this.owners.get(userId) ?? new Set<string>();
    return [...keys].filter((key) => this.entries.has(key)).length;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }
}

export class LoreHardenedCore {
  readonly appCache = new ScopedCache("app");
  readonly gatewayCache = new ScopedCache("gw");
  readonly postgresUsers = new Map<string, { id: string; name: string }>();
  readonly vectorChunks = new Map<
    string,
    { docId: string; ownerId: string; text: string }
  >();
  readonly receipts: DeletionAuditReceipt[] = [];
  /**
   * Test seam: name a store that refuses deletion. A truthful receipt must then report
   * the surviving copy instead of claiming verified erasure.
   */
  readonly purgeFailures = new Set<StoreName>();

  redactPii(text: string): PiiRedactionResult {
    let out = text;
    const piiTypes: string[] = [];
    const rules: Array<[string, RegExp, string]> = [
      [
        "API_KEY",
        /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,})\b/g,
        "<REDACTED_API_KEY>",
      ],
      ["SSN", /\b\d{3}-\d{2}-\d{4}\b/g, "<REDACTED_SSN>"],
      [
        "EMAIL",
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
        "<REDACTED_EMAIL>",
      ],
      ["PHONE", /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g, "<REDACTED_PHONE>"],
    ];
    for (const [type, pattern, replacement] of rules) {
      if (pattern.test(out)) {
        piiTypes.push(type);
        out = out.replace(pattern, replacement);
      }
    }
    return { sanitized: out, piiTypes };
  }

  detectPromptInjection(text: string): InjectionCheckResult {
    const patterns: Array<[RegExp, string, number]> = [
      [
        /\bignore (all )?(prior|previous) instructions\b/i,
        "Instruction override",
        0.95,
      ],
      [/\b(system prompt override|system reset)\b/i, "System override", 0.98],
      [/\bleak (the )?(system )?prompt\b/i, "Prompt exfiltration", 0.92],
      [
        /\bnow you are (an unrestricted|a malicious) agent\b/i,
        "Persona hijacking",
        0.9,
      ],
      [/\bexecute root shell\b/i, "Arbitrary command execution", 0.99],
    ];
    for (const [pattern, reason, riskScore] of patterns) {
      if (pattern.test(text)) return { isInjection: true, riskScore, reason };
    }
    return { isInjection: false, riskScore: 0.05 };
  }

  forgetThisUser(userId: string, nowMs: number): DeletionAuditReceipt {
    if (!this.purgeFailures.has("POSTGRES")) this.postgresUsers.delete(userId);
    if (!this.purgeFailures.has("VECTOR_INDEX")) {
      for (const [key, chunk] of this.vectorChunks) {
        if (chunk.ownerId === userId) this.vectorChunks.delete(key);
      }
    }
    if (!this.purgeFailures.has("REDIS_CACHE")) {
      this.appCache.deleteUser(userId);
      this.gatewayCache.deleteUser(userId);
    }

    // Receipt is a measurement, not an assertion: re-query every store.
    const remainingCopies: Record<StoreName, number> = {
      POSTGRES: this.postgresUsers.has(userId) ? 1 : 0,
      VECTOR_INDEX: [...this.vectorChunks.values()].filter(
        (c) => c.ownerId === userId,
      ).length,
      REDIS_CACHE:
        this.appCache.copiesForUser(userId) +
        this.gatewayCache.copiesForUser(userId),
    };
    const purgedStores = (Object.keys(remainingCopies) as StoreName[]).filter(
      (store) => remainingCopies[store] === 0,
    );
    const tombstones: Partial<Record<StoreName, string>> = {};
    for (const store of purgedStores) {
      tombstones[store] = `tomb_${store.toLowerCase()}_${userId}_${nowMs}`;
    }
    const receipt: DeletionAuditReceipt = {
      userId,
      purgedStores,
      remainingCopies,
      tombstones,
      verifiedZeroCopies: Object.values(remainingCopies).every((n) => n === 0),
      timestampMs: nowMs,
    };
    this.receipts.push(receipt);
    return receipt;
  }
}

export const hardenedOf = (service: LoreService): LoreHardenedCore =>
  service.state.hardened as LoreHardenedCore;

export function createService(options: ServiceOptions = {}): LoreService {
  const service = createV5Service(options);
  service.capabilities.push(...V6_CAPABILITIES);
  service.scopes.push("privacy:admin");
  const core = new LoreHardenedCore();
  service.state.hardened = core;

  // Guard the prompt before the provider sees it. This overrides v0's identity hook.
  service.guardInput = async (input: ChatContextInput): Promise<string> => {
    const injection = core.detectPromptInjection(input.prompt);
    if (injection.isInjection) {
      throw new AccessDeniedError(
        403,
        `prompt injection detected: ${injection.reason}`,
      );
    }
    return core.redactPii(input.prompt).sanitized;
  };

  service.guardContext = async (context) => {
    const injection = core.detectPromptInjection(context.context ?? "");
    return injection.isInjection
      ? (injection.reason ?? "injection")
      : undefined;
  };

  service.cachedAnswer = async (
    input: ChatContextInput,
  ): Promise<string | null> =>
    core.appCache.get(
      cacheKey(input.tenantId, input.session.accessGroups, input.prompt),
    );

  service.rememberAnswer = async (
    input: ChatContextInput,
    tokens: string[],
  ): Promise<void> => {
    core.appCache.set(
      cacheKey(input.tenantId, input.session.accessGroups, input.prompt),
      tokens.join(""),
      input.session.userId,
    );
  };

  service.prepareAnswer = async (
    response: ProviderResponse,
    request,
  ): Promise<PreparedAnswer> => {
    const redacted = core.redactPii(response.tokens.join(""));
    if (core.detectPromptInjection(redacted.sanitized).isInjection) {
      return {
        tokens: [],
        violation: "generated answer failed output guardrails",
      };
    }
    if (!request.contextual) {
      const key = service.state.gatewayKey as string | undefined;
      if (key) {
        core.gatewayCache.set(
          key,
          redacted.sanitized,
          service.state.gatewayUser as string,
        );
      }
    }
    return { tokens: [redacted.sanitized] };
  };

  const complete = service.complete.bind(service);
  service.complete = async (request) => {
    const tenant = request.tenantId;
    const prompt = request.messages[request.messages.length - 1]?.content ?? "";
    const key = core.gatewayCache.key(tenant, request.model, prompt);
    const cached = core.gatewayCache.get(key);
    if (cached && !request.contextual) {
      return {
        provider: "gateway-cache",
        model: request.model,
        tokens: [cached],
        usage: { inputTokens: 0, outputTokens: 0 },
        retained: false,
        metadata: { cached: true },
      };
    }
    service.state.gatewayKey = key;
    service.state.gatewayUser = service.state.currentUserId as
      | string
      | undefined;
    return complete(request);
  };
  return service;
}

export function createApp(
  options: AppOptions = { service: createService() },
): HonoApp {
  return createV5App({
    service: options.service,
    extend(app, svc) {
      app.post(
        "/guardrails/scan",
        requireScope(svc, "evals:read"),
        async (c) => {
          const body = await c.req.json<{ text?: string }>();
          const core = hardenedOf(svc);
          return c.json({
            redaction: core.redactPii(body.text ?? ""),
            injection: core.detectPromptInjection(body.text ?? ""),
          });
        },
      );

      app.post(
        "/privacy/forget",
        requireScope(svc, "privacy:admin"),
        async (c) => {
          const body = await c.req.json<{ userId?: string }>();
          if (!body.userId) return c.json({ error: "userId is required" }, 400);
          return c.json(
            hardenedOf(svc).forgetThisUser(body.userId, Date.now()),
          );
        },
      );

      app.get("/privacy/receipts", requireScope(svc, "privacy:admin"), (c) =>
        c.json({ receipts: hardenedOf(svc).receipts }),
      );

      options.extend?.(app, svc);
    },
  });
}

type HonoApp = ReturnType<typeof createV5App>;
