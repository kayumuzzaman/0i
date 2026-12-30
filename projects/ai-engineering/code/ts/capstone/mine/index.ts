/**
 * Your Lore capstone, version 0: the starting point. Nothing here works yet.
 *
 * `pnpm capstone 0` runs the v0 checkpoints against this file, and they fail until you
 * build what Chapter 38 describes. The types below are the contract the tests and every
 * later version rely on; each function and method throws until you write it.
 *
 * Stuck, or want to start further on? `make capstone-catch-up N=0` (or `pnpm
 * capstone-catch-up 0`) replaces this file with the reference v0, and N=1 to N=7 with a
 * later version. `git restore capstone/mine` brings this empty start back.
 */
import type { Hono } from "hono";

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

/** Thrown by every part you have not written yet. */
function todo(symbol: string, step: string): never {
  throw new Error(`not implemented yet: ${symbol} (Chapter 38, ${step})`);
}

export type Scope = string;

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

/** Step 1 (§38.3): a signed, scoped session credential that expires. */
export class LoreAuthManager {
  constructor(readonly secretKey?: string) {}

  createSessionToken(
    _user: {
      userId: string;
      tenantId: string;
      role?: string;
      accessGroups?: string[];
      scopes?: Scope[];
    },
    _ttlSeconds: number,
    _nowSeconds: number,
  ): string {
    return todo("LoreAuthManager.createSessionToken", "step 1");
  }

  /** null for a token that is tampered with, expired or signed with another key. */
  verifySessionToken(_token: string, _nowSeconds: number): LoreSession | null {
    return todo("LoreAuthManager.verifySessionToken", "step 1");
  }
}

export interface StreamEvent {
  id: number;
  event: string;
  data: string;
}

export type EventOwner = Pick<LoreSession, "tenantId" | "userId">;

/** Step 2 (§38.4): one append-only event buffer per user, replayed by cursor. */
export class LoreStreamingChat {
  emit(
    _owner: EventOwner,
    _event: string,
    _payload: Record<string, unknown>,
  ): StreamEvent {
    return todo("LoreStreamingChat.emit", "step 2");
  }

  frame(_record: StreamEvent): string {
    return todo("LoreStreamingChat.frame", "step 2");
  }

  getEventsSince(_owner: EventOwner, _cursor: number): StreamEvent[] {
    return todo("LoreStreamingChat.getEventsSince", "step 2");
  }
}

/** What a provider is asked. Recordings are keyed by a hash of exactly this. */
export interface ProviderRequest {
  purpose: string;
  model: string;
  tenantId: string;
  contextual?: boolean;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
}

export interface ProviderResponse {
  provider: string;
  model: string;
  tokens: string[];
  usage: { inputTokens: number; outputTokens: number };
  retained: boolean;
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

/** Step 3 (§38.5): the same request always gives the same key. */
export function providerKey(_request: ProviderRequest): string {
  return todo("providerKey", "step 3");
}

/** Step 3 (§38.5): answer from recordings; fail loudly for a request never recorded. */
export class RecordedProvider implements LoreProvider {
  constructor(
    readonly recordings: Readonly<Record<string, ProviderResponse>>,
  ) {}

  async complete(_request: ProviderRequest): Promise<ProviderResponse> {
    return todo("RecordedProvider.complete", "step 3");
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

export interface ServiceOptions {
  secretKey?: string;
  provider?: LoreProvider;
  clock?: () => number;
  /** Opens `POST /auth/session` for local development; off unless you say so. */
  allowDevSessions?: boolean;
}

/** Step 4 (§38.6): the state every later version extends. */
export class LoreService {
  constructor(readonly options: ServiceOptions = {}) {
    todo("LoreService", "step 4");
  }
}

export function createService(options: ServiceOptions = {}): LoreService {
  return new LoreService(options);
}

export type Env = { Variables: { session: LoreSession } };
export type LoreEnv = Env;

export interface AppOptions {
  service: LoreService;
  extend?: (app: Hono<Env>, service: LoreService) => void;
}

/** Step 5 (§38.7): /health, /capabilities, /chat as SSE and /events with a cursor. */
export function createApp(_options: AppOptions): Hono<Env> {
  return todo("createApp", "step 5");
}

export function startServer(_app: Hono<Env>, _port = 0): never {
  return todo("startServer", "step 5");
}
