/**
 * Lore Capstone v0 — the base of the cumulative build.
 *
 * This is a real Hono HTTP service. It owns the four pieces every later version inherits:
 * scoped session credentials, an SSE stream with cursor replay, a provider seam fed by
 * recorded fixtures, and a capability manifest. Nothing downstream re-implements these.
 */
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { serve } from "@hono/node-server";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { stream } from "hono/streaming";

export const VERSION = "v0" as const;
export const BASE_CAPABILITIES: readonly string[] = [
  "http.sse",
  "auth.scoped-sessions",
  "provider.recorded-fixtures",
  "events.replay",
];
export const BASE_SCOPES: readonly string[] = [
  "chat:read",
  "events:read",
  "admin",
];

export type Scope = string;
export const ACCESS = { denied: "Cross-tenant access denied" } as const;

export interface LoreSession {
  userId: string;
  tenantId: string;
  role: string;
  accessGroups: string[];
  scopes: Scope[];
  expiresAt: number;
}

/** Whose data this is. A user id is only unique inside its tenant. */
export const ownerKey = (tenantId: string, userId: string): string =>
  JSON.stringify([tenantId, userId]);

/**
 * Signed, scoped credential. HMAC over base64url payload; no live key involved.
 * Without a configured key each process makes its own: a default written in the source
 * would let every reader of the source sign a session.
 */
export class LoreAuthManager {
  constructor(
    private readonly secretKey: string = randomBytes(32).toString("hex"),
  ) {}

  createSessionToken(
    user: {
      userId: string;
      tenantId: string;
      role?: string;
      accessGroups?: string[];
      scopes?: Scope[];
    },
    ttlSeconds = 3600,
    nowSeconds = 0,
  ): string {
    const session: LoreSession = {
      userId: user.userId,
      tenantId: user.tenantId,
      role: user.role ?? "member",
      accessGroups: [...(user.accessGroups ?? ["public"])],
      scopes: [...(user.scopes ?? ["chat:read", "events:read"])],
      expiresAt: nowSeconds + ttlSeconds,
    };
    const encoded = Buffer.from(JSON.stringify(session)).toString("base64url");
    return `lore.${encoded}.${this.sign(encoded)}`;
  }

  verifySessionToken(token: string, nowSeconds = 0): LoreSession | null {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "lore") return null;
    const expected = this.sign(parts[1]);
    const a = Buffer.from(expected);
    const b = Buffer.from(parts[2]);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      const session = JSON.parse(
        Buffer.from(parts[1], "base64url").toString("utf-8"),
      ) as LoreSession;
      if (
        typeof session.userId !== "string" ||
        typeof session.tenantId !== "string" ||
        !Array.isArray(session.scopes) ||
        !Array.isArray(session.accessGroups) ||
        nowSeconds > session.expiresAt
      ) {
        return null;
      }
      return session;
    } catch {
      return null;
    }
  }

  private sign(encoded: string): string {
    return createHmac("sha256", this.secretKey)
      .update(encoded)
      .digest("hex")
      .slice(0, 32);
  }
}

export interface StreamEvent {
  id: number;
  event: string;
  data: string;
}

/** The two fields of a session that say whose events these are. */
export type EventOwner = Pick<LoreSession, "tenantId" | "userId">;

/**
 * One append-only SSE buffer per user, so a replay can only return the caller's own events.
 * Later versions add their own event names to it.
 */
export class LoreStreamingChat {
  private readonly buffers = new Map<string, StreamEvent[]>();

  emit(
    owner: EventOwner,
    event: string,
    payload: Record<string, unknown>,
  ): StreamEvent {
    const key = ownerKey(owner.tenantId, owner.userId);
    const buffer = this.buffers.get(key) ?? [];
    this.buffers.set(key, buffer);
    const record: StreamEvent = {
      id: buffer.length + 1,
      event,
      data: JSON.stringify(payload),
    };
    buffer.push(record);
    return record;
  }

  /** v6 erases a user and then counts what is left; `owner` is an `ownerKey`. */
  deleteOwner(owner: string): void {
    this.buffers.delete(owner);
  }

  copiesOf(owner: string): number {
    return this.buffers.get(owner)?.length ?? 0;
  }

  frame(record: StreamEvent): string {
    return `id: ${record.id}\nevent: ${record.event}\ndata: ${record.data}\n\n`;
  }

  getEventsSince(owner: EventOwner, cursor: number): StreamEvent[] {
    const buffer = this.buffers.get(ownerKey(owner.tenantId, owner.userId));
    return (buffer ?? []).filter((e) => e.id > cursor);
  }
}

/** What a provider is asked. The seam is typed; fixtures are keyed by a hash of it. */
export interface ProviderRequest {
  purpose: string;
  model: string;
  tenantId: string;
  /** True when retrieved documents were added: such calls must never enter a gateway cache. */
  contextual?: boolean;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
}

export interface ProviderResponse {
  provider: string;
  model: string;
  tokens: string[];
  usage: { inputTokens: number; outputTokens: number };
  /** True when the provider would retain prompts or use them for training. */
  retained: boolean;
  /** Typed seam metadata a recording carries with the completion (e.g. confidence). */
  metadata?: Record<string, unknown>;
}

export interface LoreProvider {
  complete(request: ProviderRequest): Promise<ProviderResponse>;
}

export class ProviderFixtureMissingError extends Error {
  override name = "ProviderFixtureMissingError";
  constructor(readonly key: string) {
    super(`No recorded provider fixture for request ${key}`);
  }
}

/** Deterministic key for a request: tests register a fixture, then assert the service used it. */
export function providerKey(request: ProviderRequest): string {
  return createHash("sha256")
    .update(JSON.stringify(request))
    .digest("hex")
    .slice(0, 24);
}

export class RecordedProvider implements LoreProvider {
  constructor(
    private readonly recordings: Readonly<Record<string, ProviderResponse>>,
  ) {}

  async complete(request: ProviderRequest): Promise<ProviderResponse> {
    const key = providerKey(request);
    const response = this.recordings[key];
    if (!response) throw new ProviderFixtureMissingError(key);
    return structuredClone(response);
  }
}

export class AccessDeniedError extends Error {
  override name = "AccessDeniedError";
  constructor(
    readonly status: 401 | 403 | 429,
    message: string,
  ) {
    super(message);
  }
}

/** A guard held back what the model wrote (v6). Its tokens were spent all the same. */
export class HeldBackError extends Error {
  override name = "HeldBackError";
  constructor(
    message: string,
    readonly usage: ProviderResponse["usage"],
  ) {
    super(message);
  }
}

export interface ChatContextInput {
  prompt: string;
  tenantId: string;
  session: LoreSession;
  model?: string;
}

export interface ChatContext {
  context?: string;
  citations: Array<{ marker: string; docId: string; title: string }>;
  /** True when a part of the context is for this user only: such an answer is not cached. */
  personal?: boolean;
}

export interface PreparedAnswer {
  tokens: string[];
  violation?: string;
}

export interface ServiceOptions {
  secretKey?: string;
  provider?: LoreProvider;
  clock?: () => number;
  /**
   * Opens `POST /auth/session`, which gives anyone a session for any tenant and scope.
   * For local development only: in production an identity provider signs people in.
   */
  allowDevSessions?: boolean;
}

/** State shared by the whole version chain. Extensions add fields to `state`. */
export class LoreService {
  readonly auth: LoreAuthManager;
  readonly provider: LoreProvider;
  readonly stream = new LoreStreamingChat();
  readonly capabilities: string[] = [...BASE_CAPABILITIES];
  readonly scopes: string[] = [...BASE_SCOPES];
  readonly usage = { inputTokens: 0, outputTokens: 0 };
  /** Extension state, owned by the version that writes it. */
  readonly state: Record<string, unknown> = {};

  constructor(readonly options: ServiceOptions = {}) {
    this.auth = new LoreAuthManager(options.secretKey);
    this.provider =
      options.provider ??
      new RecordedProvider({
        // An empty recording is deliberate: a service with no fixture cannot answer.
      });
  }

  now(): number {
    return this.options.clock?.() ?? Math.floor(Date.now() / 1000);
  }

  assertScope(session: LoreSession, scope: Scope): void {
    if (!session.scopes.includes(scope)) {
      throw new AccessDeniedError(403, `Missing required scope: ${scope}`);
    }
  }

  assertTenant(session: LoreSession, tenantId: string): void {
    if (session.tenantId !== tenantId) {
      throw new AccessDeniedError(403, "Cross-tenant access denied");
    }
  }

  buildChatRequest(input: {
    model: string;
    prompt: string;
    tenantId: string;
    context?: string;
  }): ProviderRequest {
    return {
      purpose: "chat",
      model: input.model,
      tenantId: input.tenantId,
      contextual: Boolean(input.context),
      messages: [
        { role: "system", content: "Answer using only the supplied context." },
        {
          role: "user",
          content: input.context
            ? `${input.prompt}\n\nContext:\n${input.context}`
            : input.prompt,
        },
      ],
    };
  }

  /**
   * The one way to a model. v5 traces it, v6 guards it and v7 checks quota and policy, so
   * no route calls the provider itself. `caller` is the user who waits for the answer.
   */
  async complete(
    request: ProviderRequest,
    _caller?: LoreSession,
  ): Promise<ProviderResponse> {
    const response = await this.provider.complete(request);
    this.usage.inputTokens += response.usage.inputTokens;
    this.usage.outputTokens += response.usage.outputTokens;
    return response;
  }

  /** Overridden by v1+ to add retrieval context and citations. */
  async chatContext(_input: ChatContextInput): Promise<ChatContext> {
    return { citations: [] };
  }

  /** Overridden by v6 to redact an untrusted prompt before the provider sees it. */
  async guardInput(input: ChatContextInput): Promise<string> {
    return input.prompt;
  }

  /** Overridden by v6: reject untrusted retrieved content before it reaches a provider. */
  async guardContext(_context: ChatContext): Promise<string | undefined> {
    return undefined;
  }

  /** Overridden by v6: only answers keyed to this tenant and groups may be reused. */
  async cachedAnswer(_input: ChatContextInput): Promise<string | null> {
    return null;
  }

  /** Overridden by v6: cache a guarded answer with its owner for exact erasure. */
  async rememberAnswer(
    _input: ChatContextInput,
    _tokens: string[],
  ): Promise<void> {}

  /** Overridden by v6 to hold back answers that fail output guardrails. */
  async prepareAnswer(
    response: ProviderResponse,
    _request: ProviderRequest,
  ): Promise<PreparedAnswer> {
    return { tokens: response.tokens };
  }
}

export const createService = (options: ServiceOptions = {}): LoreService =>
  new LoreService(options);

export type Env = { Variables: { session: LoreSession } };
export type LoreEnv = Env;

/** HTTP middleware: a valid credential AND the scope the route needs. */
export function requireScope(
  service: LoreService,
  scope: Scope,
): MiddlewareHandler<Env> {
  return async (c, next) => {
    const header = c.req.header("Authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const session = service.auth.verifySessionToken(token, service.now());
    if (!session) {
      c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
      return c.json({ error: "invalid or expired credential" }, 401);
    }
    if (!session.scopes.includes(scope)) {
      c.header(
        "WWW-Authenticate",
        `Bearer error="insufficient_scope", scope="${scope}"`,
      );
      return c.json({ error: `missing scope ${scope}` }, 403);
    }
    c.set("session", session);
    await next();
  };
}

export interface AppOptions {
  service: LoreService;
  /** Later versions mount their own routes on the same Hono app. */
  extend?: (app: Hono<Env>, service: LoreService) => void;
}

/** The JSON object in the body. Anything else, such as `null` or broken JSON, counts as empty. */
export async function jsonBody<T extends object>(
  c: Context,
): Promise<Partial<T>> {
  const body: unknown = await c.req.json().catch(() => null);
  const isObject =
    typeof body === "object" && body !== null && !Array.isArray(body);
  return isObject ? (body as Partial<T>) : {};
}

export function createApp({ service, extend }: AppOptions): Hono<Env> {
  const app = new Hono<Env>();

  // A refusal from any layer below a route: injection, provider policy, quota.
  app.onError((error, c) => {
    if (error instanceof AccessDeniedError) {
      return c.json({ error: error.message }, error.status);
    }
    if (error instanceof HeldBackError) {
      return c.json({ error: error.message }, 502);
    }
    console.error(error);
    return c.json({ error: "internal error" }, 500);
  });

  app.get("/health", (c) => c.json({ status: "ok", version: VERSION }));

  app.get("/capabilities", (c) =>
    c.json({
      version: VERSION,
      capabilities: service.capabilities,
      scopes: service.scopes,
      transport: "streamable-http + server-sent events",
    }),
  );

  app.post("/auth/session", async (c) => {
    if (!service.options.allowDevSessions) {
      return c.json({ error: "development sessions are switched off" }, 403);
    }
    const body = await jsonBody<{
      userId?: string;
      tenantId?: string;
      role?: string;
      accessGroups?: string[];
      scopes?: Scope[];
      ttlSeconds?: number;
    }>(c);
    if (!body.userId || !body.tenantId) {
      return c.json({ error: "userId and tenantId are required" }, 400);
    }
    const token = service.auth.createSessionToken(
      {
        userId: body.userId,
        tenantId: body.tenantId,
        role: body.role,
        accessGroups: body.accessGroups,
        scopes: body.scopes,
      },
      body.ttlSeconds ?? 3600,
      service.now(),
    );
    return c.json({
      token,
      tokenType: "Bearer",
      session: service.auth.verifySessionToken(token, service.now()),
    });
  });

  app.post("/chat", requireScope(service, "chat:read"), async (c) => {
    const session = c.get("session");
    const body = await jsonBody<{
      prompt?: string;
      tenantId?: string;
      model?: string;
      cursor?: number;
    }>(c);
    if (typeof body.prompt !== "string" || body.prompt.trim() === "") {
      return c.json({ error: "prompt must be a non-empty string" }, 400);
    }
    const tenantId = body.tenantId ?? session.tenantId;
    try {
      service.assertTenant(session, tenantId);
    } catch (error) {
      return deny(c, error);
    }
    const model = body.model ?? "lore-local";
    const hookInput: ChatContextInput = {
      prompt: body.prompt,
      tenantId,
      session,
      model,
    };
    /** Store an event under this user and return it as an SSE frame. */
    const emit = (event: string, payload: Record<string, unknown>): string =>
      service.stream.frame(service.stream.emit(session, event, payload));
    let context: ChatContext;
    let safePrompt: string;
    try {
      context = await service.chatContext(hookInput);
      safePrompt = await service.guardInput(hookInput);
    } catch (error) {
      return deny(c, error);
    }
    const contextViolation = await service.guardContext(context);
    if (contextViolation) {
      return stream(c, async (sse) => {
        sse.write(
          emit("held_back", {
            reason: `untrusted retrieved content blocked: ${contextViolation}`,
          }),
        );
        sse.write(emit("finish", { reason: "held_back" }));
      });
    }
    // An answer with this user's own context is theirs alone: neither read nor stored.
    const cached = context.personal
      ? null
      : await service.cachedAnswer(hookInput);
    if (cached !== null) {
      return stream(c, async (sse) => {
        sse.write(
          emit("meta", {
            version: VERSION,
            capabilities: service.capabilities,
            cached: true,
          }),
        );
        for (const citation of context.citations) {
          sse.write(emit("citation", citation));
        }
        sse.write(emit("token", { token: cached }));
        sse.write(emit("finish", { reason: "cache" }));
      });
    }
    const request = service.buildChatRequest({
      model,
      prompt: safePrompt,
      tenantId,
      context: context.context,
    });
    let response: ProviderResponse;
    try {
      response = await service.complete(request, session);
    } catch (error) {
      if (error instanceof AccessDeniedError) throw error;
      // Do not leak fixture keys to callers; tests assert the typed seam directly.
      return c.json({ error: "upstream provider unavailable" }, 502);
    }
    const prepared = await service.prepareAnswer(response, request);
    return stream(c, async (sse) => {
      sse.write(
        emit("meta", {
          version: VERSION,
          capabilities: service.capabilities,
          requestKey: providerKey(request),
        }),
      );
      for (const citation of context.citations) {
        sse.write(emit("citation", citation));
      }
      if (prepared.violation) {
        sse.write(emit("held_back", { reason: prepared.violation }));
      } else {
        if (!context.personal)
          await service.rememberAnswer(hookInput, prepared.tokens);
        for (const token of prepared.tokens)
          sse.write(emit("token", { token }));
        sse.write(
          emit("usage", {
            inputTokens: response.usage.inputTokens,
            outputTokens: response.usage.outputTokens,
          }),
        );
      }
      sse.write(
        emit("finish", { reason: prepared.violation ? "held_back" : "stop" }),
      );
    });
  });

  app.get("/events", requireScope(service, "events:read"), (c) => {
    const session = c.get("session");
    const tenantId = c.req.query("tenantId") ?? session.tenantId;
    try {
      service.assertTenant(session, tenantId);
    } catch (error) {
      return deny(c, error);
    }
    const cursor = Number(c.req.query("cursor") ?? "0");
    return c.json({
      tenantId,
      events: service.stream.getEventsSince(
        session,
        Number.isFinite(cursor) ? cursor : 0,
      ),
    });
  });

  extend?.(app, service);
  return app;
}

function deny(c: Context<Env>, error: unknown): Response {
  const denied = error as AccessDeniedError;
  const status = denied.status ?? 403;
  c.header("WWW-Authenticate", `Bearer error="insufficient_scope"`);
  return c.json({ error: denied.message }, status);
}

/** Real network entry point; `createApp().request()` is used for fast in-process tests. */
export function startServer(app: Hono<Env>, port = 0) {
  return serve({ fetch: app.fetch, port });
}
