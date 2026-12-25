/**
 * Lore Capstone v6 = v5 + guardrails and verifiable erasure.
 *
 * Every provider call (chat, agent plan, digest, media) passes the same guard, which
 * refuses an injected text and redacts personal data. An answer is held back until it
 * passes as well, both caches are keyed by tenant and access groups, and an erasure
 * receipt is computed by re-querying the four stores it names. A store that refuses
 * deletion is reported as still holding a copy; receipts never claim more than the
 * re-query proves.
 */
import {
  AccessDeniedError,
  type AppOptions,
  type ChatContext,
  type ChatContextInput,
  createApp as createV5App,
  createService as createV5Service,
  type LoreService,
  type LoreSession,
  type LoreStreamingChat,
  ownerKey,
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

export type StoreName =
  | "POSTGRES"
  | "VECTOR_INDEX"
  | "REDIS_CACHE"
  | "REPLAY_BUFFER";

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
  tenantId: string;
  userId: string;
  purgedStores: StoreName[];
  remainingCopies: Record<StoreName, number>;
  tombstones: Partial<Record<StoreName, string>>;
  verifiedZeroCopies: boolean;
  timestampMs: number;
}

const groupsOf = (session: LoreSession): string[] =>
  [...new Set(session.accessGroups)].sort();

/** An inline Markdown image or link with a plain https URL: `[text](url "title")`. */
const INLINE_LINK = /!?\[[^[\]]*\]\((https:\/\/[^\s()<>\\]+)(?:\s+"[^"]*")?\)/g;
/** A link target. Without one of these four signs it is code, such as `list[0](x)`. */
const TARGET = String.raw`\s*<?[^\s)]*[:/\\&]`;
const OTHER_LINK = new RegExp(
  String.raw`!\[|\]\(${TARGET}|^ {0,3}\[(?!\^)[^\]]+\]:${TARGET}|<(?:img|a)\b`,
  "im",
);

/**
 * App answers and gateway calls are separate stores with exact per-user ownership. An
 * owner is an `ownerKey(tenantId, userId)`: a user id alone is not unique.
 */
export class ScopedCache {
  private readonly entries = new Map<string, string>();
  private readonly owners = new Map<string, Set<string>>();

  constructor(private readonly prefix: "app" | "gw") {}

  key(...parts: unknown[]): string {
    return `${this.prefix}:${JSON.stringify(parts)}`;
  }

  get(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  set(key: string, value: string, owner: string): void {
    this.entries.set(key, value);
    const owned = this.owners.get(owner) ?? new Set<string>();
    owned.add(key);
    this.owners.set(owner, owned);
  }

  deleteOwner(owner: string): number {
    const keys = this.owners.get(owner) ?? new Set<string>();
    let removed = 0;
    for (const key of keys) if (this.entries.delete(key)) removed++;
    this.owners.delete(owner);
    return removed;
  }

  copiesOf(owner: string): number {
    const keys = this.owners.get(owner) ?? new Set<string>();
    return [...keys].filter((key) => this.entries.has(key)).length;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }
}

export class LoreHardenedCore {
  readonly appCache = new ScopedCache("app");
  readonly gatewayCache = new ScopedCache("gw");
  /** Keyed by `ownerKey`, like the `ownerId` of a chunk and the owners of both caches. */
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
  /** Hosts that an image or a link in an answer may point to. */
  readonly allowedLinkHosts = new Set<string>();

  constructor(private readonly stream: LoreStreamingChat) {}

  redactPii(text: string): PiiRedactionResult {
    let out = text;
    const piiTypes: string[] = [];
    const rules: Array<[string, RegExp, string]> = [
      [
        "API_KEY",
        /\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g,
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

  /** The guard in front of every provider call: refuse an injection, redact the rest. */
  guardText(text: string): string {
    const injection = this.detectPromptInjection(text);
    if (injection.isInjection) {
      throw new AccessDeniedError(
        403,
        `prompt injection detected: ${injection.reason}`,
      );
    }
    return this.redactPii(text).sanitized;
  }

  /**
   * A browser fetches an image as soon as it renders, and a link hides its URL behind a
   * text, so both can carry data out. Only inline ones to an allowed host pass; any other
   * way to write one (reference style, raw HTML) counts as unsafe. A bare URL is not
   * checked: the reader sees where it goes.
   */
  hasUnsafeLink(answer: string): boolean {
    const rest = answer.replace(INLINE_LINK, (link, url: string) => {
      const host = URL.canParse(url) ? new URL(url).hostname : "";
      return this.allowedLinkHosts.has(host) ? "" : link;
    });
    return OTHER_LINK.test(rest);
  }

  /** Copies of one user's data that the stores hold right now. */
  copiesOf(owner: string): Record<StoreName, number> {
    return {
      POSTGRES: this.postgresUsers.has(owner) ? 1 : 0,
      VECTOR_INDEX: [...this.vectorChunks.values()].filter(
        (c) => c.ownerId === owner,
      ).length,
      REDIS_CACHE:
        this.appCache.copiesOf(owner) + this.gatewayCache.copiesOf(owner),
      REPLAY_BUFFER: this.stream.copiesOf(owner),
    };
  }

  forgetThisUser(
    tenantId: string,
    userId: string,
    nowMs: number,
  ): DeletionAuditReceipt {
    const owner = ownerKey(tenantId, userId);
    if (!this.purgeFailures.has("POSTGRES")) this.postgresUsers.delete(owner);
    if (!this.purgeFailures.has("VECTOR_INDEX")) {
      for (const [key, chunk] of this.vectorChunks) {
        if (chunk.ownerId === owner) this.vectorChunks.delete(key);
      }
    }
    if (!this.purgeFailures.has("REDIS_CACHE")) {
      this.appCache.deleteOwner(owner);
      this.gatewayCache.deleteOwner(owner);
    }
    if (!this.purgeFailures.has("REPLAY_BUFFER")) {
      this.stream.deleteOwner(owner);
    }

    // Receipt is a measurement, not an assertion: re-query every store.
    const remainingCopies = this.copiesOf(owner);
    const purgedStores = (Object.keys(remainingCopies) as StoreName[]).filter(
      (store) => remainingCopies[store] === 0,
    );
    const tombstones: Partial<Record<StoreName, string>> = {};
    for (const store of purgedStores) {
      tombstones[store] = `tomb_${store.toLowerCase()}_${userId}_${nowMs}`;
    }
    const receipt: DeletionAuditReceipt = {
      tenantId,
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
  const core = new LoreHardenedCore(service.stream);
  service.state.hardened = core;

  // v0 builds the request from the guarded prompt, so its key matches what is sent.
  service.guardInput = async (input: ChatContextInput): Promise<string> =>
    core.guardText(input.prompt);

  service.guardContext = async (
    context: ChatContext,
  ): Promise<string | undefined> => {
    const injection = core.detectPromptInjection(context.context ?? "");
    return injection.isInjection
      ? (injection.reason ?? "injection")
      : undefined;
  };

  const appKey = (input: ChatContextInput): string =>
    core.appCache.key(
      input.tenantId,
      groupsOf(input.session),
      input.prompt.trim().toLowerCase(),
    );

  service.cachedAnswer = async (
    input: ChatContextInput,
  ): Promise<string | null> => core.appCache.get(appKey(input));

  service.rememberAnswer = async (
    input: ChatContextInput,
    tokens: string[],
  ): Promise<void> => {
    core.appCache.set(
      appKey(input),
      tokens.join(""),
      ownerKey(input.tenantId, input.session.userId),
    );
  };

  service.prepareAnswer = async (
    response: ProviderResponse,
  ): Promise<PreparedAnswer> => {
    const { sanitized } = core.redactPii(response.tokens.join(""));
    if (core.detectPromptInjection(sanitized).isInjection) {
      return {
        tokens: [],
        violation: "generated answer failed output guardrails",
      };
    }
    if (core.hasUnsafeLink(sanitized)) {
      return {
        tokens: [],
        violation: "generated answer links to a host that is not allowed",
      };
    }
    return { tokens: [sanitized] };
  };

  const complete = service.complete.bind(service);
  service.complete = async (request, caller) => {
    const guarded = {
      ...request,
      // The system text is ours; everything else may come from a user or a document.
      messages: request.messages.map((m) =>
        m.role === "system" ? m : { ...m, content: core.guardText(m.content) },
      ),
    };
    // Only chat answers without retrieved documents are reused, and only for a user with
    // the same groups who sends the same text to the same model.
    if (!caller || request.purpose !== "chat" || request.contextual) {
      return complete(guarded, caller);
    }
    const key = core.gatewayCache.key(
      request.tenantId,
      groupsOf(caller),
      request.model,
      guarded.messages,
    );
    const cached = core.gatewayCache.get(key);
    if (cached !== null) {
      return {
        provider: "gateway-cache",
        model: request.model,
        tokens: [cached],
        usage: { inputTokens: 0, outputTokens: 0 },
        retained: false,
        metadata: { cached: true },
      };
    }
    const response = await complete(guarded, caller);
    core.gatewayCache.set(
      key,
      core.redactPii(response.tokens.join("")).sanitized,
      ownerKey(caller.tenantId, caller.userId),
    );
    return response;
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
          // An administrator erases users of the own tenant only.
          const { tenantId } = c.get("session");
          return c.json(
            hardenedOf(svc).forgetThisUser(tenantId, body.userId, Date.now()),
          );
        },
      );

      app.get("/privacy/receipts", requireScope(svc, "privacy:admin"), (c) =>
        c.json({
          receipts: hardenedOf(svc).receipts.filter(
            (r) => r.tenantId === c.get("session").tenantId,
          ),
        }),
      );

      options.extend?.(app, svc);
    },
  });
}

type HonoApp = ReturnType<typeof createV5App>;
