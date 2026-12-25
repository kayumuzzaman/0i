/** Test helpers for the capstone's real HTTP surfaces. No canned answers live here. */
import type { Hono } from "hono";
import type {
  LoreEnv,
  LoreProvider,
  LoreService,
  LoreSession,
  ProviderRequest,
  ProviderResponse,
} from "../v7/index.ts";

export const NOW = 1_000_000;
export const TENANT = "team_sre";
export const USER = "usr_alice";
/** The probe signs the session and the service checks it, so both need this key. */
const SECRET_KEY = "test-signing-key";
export const ALL_SCOPES = [
  "chat:read",
  "events:read",
  "admin",
  "docs:write",
  "agent:run",
  "agent:approve",
  "tools:read",
  "tools:execute",
  "mcp:register",
  "sandbox:run",
  "media:read",
  "ambient:run",
  "evals:read",
  "telemetry:read",
  "privacy:admin",
  "ops:read",
  "ops:admin",
];

export interface Recording {
  request: ProviderRequest;
  response: ProviderResponse;
}

/** The surface every reference version inherits from v0. */
export interface CapstoneModule {
  createService: (options?: {
    secretKey?: string;
    provider?: LoreProvider;
    clock?: () => number;
  }) => LoreService;
  createApp: (options: {
    service: LoreService;
    extend?: (app: Hono<LoreEnv>, service: LoreService) => void;
  }) => Hono<LoreEnv>;
  RecordedProvider: new (
    recordings: Readonly<Record<string, ProviderResponse>>,
  ) => LoreProvider;
  providerKey: (request: ProviderRequest) => string;
}

export function response(
  tokens: string[],
  overrides: Partial<ProviderResponse> = {},
): ProviderResponse {
  return {
    provider: "ollama_local",
    model: "lore-local",
    tokens,
    usage: { inputTokens: tokens.length, outputTokens: tokens.length },
    retained: false,
    ...overrides,
  };
}

export interface Prepared {
  service: LoreService;
  app: Hono<LoreEnv>;
  token: string;
  request: ProviderRequest;
  key: string;
  session: LoreSession;
}

/** Register exact requests at the typed seam; a service that changes its request fails. */
export async function prepare(
  mod: CapstoneModule,
  options: {
    prompt: string;
    tokens: string[];
    scopes?: string[];
    accessGroups?: string[];
    tenantId?: string;
    providerOverrides?: Partial<ProviderResponse>;
    extra?: Recording[];
    /** Applied to both the probe and the final service so fixtures match state. */
    setup?: (service: LoreService) => void;
  },
): Promise<Prepared> {
  const tenantId = options.tenantId ?? TENANT;
  const probe = mod.createService({ secretKey: SECRET_KEY, clock: () => NOW });
  options.setup?.(probe);
  const session = probe.auth.createSessionToken(
    {
      userId: USER,
      tenantId,
      accessGroups: options.accessGroups ?? ["tenant", "sre"],
      scopes: options.scopes ?? ALL_SCOPES,
    },
    3600,
    NOW,
  );
  const decoded = probe.auth.verifySessionToken(session, NOW) as LoreSession;
  const hook = { prompt: options.prompt, tenantId, session: decoded };
  const context = await probe.chatContext(hook);
  const safePrompt = await probe.guardInput(hook);
  const request = probe.buildChatRequest({
    model: "lore-local",
    prompt: safePrompt,
    tenantId,
    context: context.context,
  });
  const key = mod.providerKey(request);
  const fixtures: Record<string, ProviderResponse> = {
    [key]: response(options.tokens, options.providerOverrides),
  };
  for (const extra of options.extra ?? []) {
    fixtures[mod.providerKey(extra.request)] = extra.response;
  }
  const service = mod.createService({
    secretKey: SECRET_KEY,
    clock: () => NOW,
    provider: new mod.RecordedProvider(fixtures),
  });
  options.setup?.(service);
  return {
    service,
    app: mod.createApp({ service }),
    token: session,
    request,
    key,
    session: decoded,
  };
}

/** Another person's credential, to check what one user can see of another. */
export function sessionFor(
  prepared: Pick<Prepared, "service">,
  user: { userId?: string; tenantId?: string; accessGroups?: string[] },
): string {
  return prepared.service.auth.createSessionToken(
    {
      userId: USER,
      tenantId: TENANT,
      accessGroups: ["tenant", "sre"],
      scopes: ALL_SCOPES,
      ...user,
    },
    3600,
    NOW,
  );
}

export function authHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export function frames(
  body: string,
): Array<{ event: string; data: Record<string, unknown> }> {
  return body
    .split("\n\n")
    .map((frame) => frame.trim())
    .filter(Boolean)
    .map((frame) => {
      const event = /^event: (.+)$/m.exec(frame)?.[1] ?? "";
      const raw = /^data: (.+)$/m.exec(frame)?.[1] ?? "{}";
      return {
        event,
        data: JSON.parse(raw) as Record<string, unknown>,
      };
    });
}

export async function capabilities(app: Hono<LoreEnv>): Promise<string[]> {
  const res = await app.request("/capabilities");
  const body = (await res.json()) as { capabilities: string[] };
  return body.capabilities;
}
