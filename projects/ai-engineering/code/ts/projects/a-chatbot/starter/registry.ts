/**
 * Project A, given code: the providers the chatbot can use, built on Chapter 7's provider
 * layer. Do not edit it; the starter and solution folders hold identical copies.
 *
 * Nothing here is new provider code. Every provider is one of Lab 07's reference classes
 * (labs/07/solution), so the request shapes, stop reasons, usage and dropped settings are
 * exactly the ones Chapter 7 tested. This file only decides:
 * - which providers the app offers, and the pinned models for each;
 * - which of them are local (their requests stay on this machine);
 * - which transport each one uses: the EXAMPLE recordings (the default) or the network
 *   (LIVE=1 only), and the key it reads on a live run.
 */
import {
  ALIASES,
  apiKey,
  MODELS,
  type Provider,
  recordedTransport,
  type Transport,
  transportFromEnv,
} from "../../../labs/07/solution/chatkit.ts";
import {
  AnthropicProvider,
  CompatibleProvider,
  GeminiProvider,
  OpenAIProvider,
} from "../../../labs/07/solution/providers.ts";

export type * from "../../../labs/07/solution/chatkit.ts";

export type Api = "anthropic" | "openai" | "gemini" | "compatible";

export type ProviderEntry = {
  id: string;
  label: string;
  /** Which of Chapter 7's provider classes speaks to it. */
  api: Api;
  /** Where its requests go. A loopback host makes the entry local. */
  baseUrl: string;
  /** The environment variable holding the key for a live run; none for Ollama. */
  keyEnv?: string;
  /** Pinned model IDs; the first is the default. */
  models: string[];
  /** The Chapter 7 recording replayed when the app runs offline. */
  recording: string;
};

const pinned = (api: string) => [
  ALIASES[api]?.default as string,
  ALIASES[api]?.small as string,
];

// #region registry
export const PROVIDERS: ProviderEntry[] = [
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    api: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    keyEnv: "ANTHROPIC_API_KEY",
    models: pinned("anthropic"),
    recording: "anthropic",
  },
  {
    id: "openai",
    label: "OpenAI",
    api: "openai",
    baseUrl: "https://api.openai.com/v1",
    keyEnv: "OPENAI_API_KEY",
    models: pinned("openai"),
    recording: "openai",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    api: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    keyEnv: "GEMINI_API_KEY",
    models: pinned("gemini"),
    recording: "gemini",
  },
  {
    id: "ollama",
    label: "Ollama (this machine)",
    api: "compatible",
    baseUrl: "http://localhost:11434/v1",
    models: [ALIASES.compatible?.default as string],
    recording: "compatible",
  },
  {
    // OpenRouter speaks the same Chat Completions dialect, but it is a hosted service.
    id: "openrouter",
    label: "OpenRouter",
    api: "compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    keyEnv: "OPENROUTER_API_KEY",
    // "~" slugs are OpenRouter's latest aliases; pin a dated slug in production.
    models: ["~anthropic/claude-sonnet-latest", "~openai/gpt-sol-latest"],
    recording: "compatible",
  },
];
// #endregion registry

// #region local
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** True only for a URL whose host is this machine. */
export function isLocalUrl(url: string): boolean {
  try {
    return LOOPBACK.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

export const isLocal = (entry: ProviderEntry): boolean =>
  isLocalUrl(entry.baseUrl);

export class LocalOnlyError extends Error {
  override name = "LocalOnlyError";
}

/** Wrap a transport so a request to any host but this machine fails before it is sent. */
export function localOnly(transport: Transport): Transport {
  return (request) => {
    if (!isLocalUrl(request.url)) {
      return Promise.reject(
        new LocalOnlyError(
          `local-only mode refused a request to ${request.url}`,
        ),
      );
    }
    return transport(request);
  };
}
// #endregion local

/** Does this model accept a reasoning-effort setting? (Chapter 7's model table.) */
export const acceptsEffort = (model: string): boolean =>
  MODELS[model]?.effort ?? false;

/** Build Chapter 7's provider for an entry. key is undefined offline. */
export function buildProvider(
  entry: ProviderEntry,
  transport: Transport,
  key?: string,
): Provider {
  const init = { transport, ...(key ? { apiKey: key } : {}) };
  switch (entry.api) {
    case "anthropic":
      return new AnthropicProvider(init);
    case "openai":
      return new OpenAIProvider(init);
    case "gemini":
      return new GeminiProvider(init);
    case "compatible":
      return new CompatibleProvider({ ...init, baseUrl: entry.baseUrl });
  }
}

export type Mode = "recorded" | "live";
type Environment = Record<string, string | undefined>;

/** How the app reaches each provider: a transport, plus the key for a live run. */
export interface Connections {
  mode: Mode;
  transport(entry: ProviderEntry): Transport;
  /** The key to send, undefined when none is needed; throws when a live key is missing. */
  key(entry: ProviderEntry): string | undefined;
  /** Can this provider be used right now? Offline, always; live, only with its key. */
  available(entry: ProviderEntry): boolean;
}

/** Offline: each provider replays its Chapter 7 recording. Requests are kept in .log. */
export function recordedConnections(): Connections & {
  log: { provider: string; url: string; body: Record<string, unknown> }[];
} {
  const log: {
    provider: string;
    url: string;
    body: Record<string, unknown>;
  }[] = [];
  return {
    mode: "recorded",
    log,
    transport(entry) {
      const replay = recordedTransport(entry.recording);
      return (request) => {
        log.push({ provider: entry.id, url: request.url, body: request.body });
        return replay(request);
      };
    },
    key: () => undefined,
    available: () => true,
  };
}

/** LIVE=1: the network, with keys from the environment. Never used by the tests. */
export function liveConnections(env: Environment = process.env): Connections {
  const network = transportFromEnv(env); // throws unless LIVE=1
  return {
    mode: "live",
    transport: () => network,
    key: (entry) => (entry.keyEnv ? apiKey(entry.keyEnv, env) : undefined),
    available: (entry) => !entry.keyEnv || Boolean(env[entry.keyEnv]),
  };
}
