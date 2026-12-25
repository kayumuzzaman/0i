/**
 * Project A starter: the chatbot service behind the HTTP API. This file is yours.
 *
 * ChatService holds the state of one conversation (the history, the chosen provider and
 * model, local-only mode) and turns one user message into a stream of app events:
 * "start", then "delta" text pieces, then exactly one "done" or "error". app.ts sends
 * those events to the browser as server-sent events.
 *
 * registry.ts (given) has the providers, isLocal, localOnly, acceptsEffort and
 * buildProvider. The types, RequestError and the constructor are done; the steps are:
 *   1. providers() and select(): the provider switch and local-only mode
 *   2. effortFor() and chat(): streaming, think harder, the turn joining the history
 *   3. history() and replaceHistory()
 *   4. app.ts: the POST /api/chat route
 * Check with `pnpm project A`.
 */
import {
  type Connections,
  type Effort,
  isLocal,
  PROVIDERS,
  type ProviderEntry,
  type StopReason,
  type Usage,
} from "./registry.ts";

/** A request the client got wrong: app.ts answers with this HTTP status and message. */
export class RequestError extends Error {
  override name = "RequestError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type ModelView = { id: string; effort: boolean };
export type ProviderView = {
  id: string;
  label: string;
  local: boolean;
  available: boolean;
  models: ModelView[];
};
/** GET /api/providers and POST /api/providers/select both return this. */
export type ProvidersView = {
  mode: "recorded" | "live";
  provider: string;
  model: string;
  localOnly: boolean;
  /** The server was started with LOCAL_ONLY=1: local-only mode cannot be turned off. */
  localOnlyLocked: boolean;
  providers: ProviderView[];
};

export type Selection = {
  provider?: unknown;
  model?: unknown;
  localOnly?: unknown;
};

export type Turn = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  message?: unknown;
  thinkHarder?: unknown;
  signal?: AbortSignal;
};

export type DoneData = {
  provider: string;
  model: string;
  /** The effort the app asked for: "high" with think harder on, null with it off. */
  reasoningEffort: Effort | null;
  /** Settings the model does not accept, left out of the request (Chapter 7). */
  droppedSettings: string[];
  stopReason: StopReason;
  providerStopReason: string;
  usage: Usage;
};

export type ChatEvent =
  | {
      event: "start";
      data: { provider: string; model: string; reasoningEffort: Effort | null };
    }
  | { event: "delta"; data: { text: string } }
  | { event: "done"; data: DoneData }
  | { event: "error"; data: { message: string } };

export const MAX_MESSAGE = 8000;
export const MAX_TURNS = 200;
export const SYSTEM_PROMPT = "You are a concise, helpful assistant.";

/**
 * Step 2. Think harder maps onto Chapter 8's effort ladder: on is "high"; off sends no
 * effort setting at all, so each model keeps its own default.
 */
export function effortFor(_thinkHarder: boolean): Effort | undefined {
  throw new RequestError(
    501,
    "TODO step 2: map think harder to a reasoning effort",
  );
}

export type ServiceOptions = {
  connections: Connections;
  /** Start in local-only mode and refuse to leave it (LOCAL_ONLY=1). */
  lockLocalOnly?: boolean;
  entries?: ProviderEntry[];
};

export class ChatService {
  protected readonly entries: ProviderEntry[];
  protected readonly connections: Connections;
  protected readonly locked: boolean;
  protected turns: Turn[] = [];
  protected entry: ProviderEntry;
  protected model: string;
  protected local: boolean;

  constructor(options: ServiceOptions) {
    this.entries = options.entries ?? PROVIDERS;
    this.connections = options.connections;
    this.locked = options.lockLocalOnly ?? false;
    this.local = this.locked;
    const first = this.local
      ? this.entries.find(isLocal)
      : this.entries.find((e) => this.connections.available(e));
    if (!first) throw new Error("no provider is available");
    this.entry = first;
    this.model = first.models[0] as string;
  }

  /**
   * Step 1. The view the page draws its menus from. In local-only mode list only local
   * providers. Each model says whether it accepts an effort setting (acceptsEffort).
   */
  providers(): ProvidersView {
    throw new RequestError(
      501,
      "TODO step 1: describe the providers and the current choice",
    );
  }

  /**
   * Step 1. Change the provider, the model and/or local-only mode, then return
   * providers(). Refuse with RequestError: 400 for an unknown provider or model, a
   * provider without its key, or a non-boolean localOnly; 403 for a hosted provider in
   * local-only mode; 409 for turning local-only off when the server locked it. Turning
   * local-only on while a hosted provider is chosen moves to the first local provider.
   * A refused change changes nothing.
   */
  select(_change: Selection): ProvidersView {
    throw new RequestError(
      501,
      "TODO step 1: switch provider, model and local-only mode",
    );
  }

  /** Step 3. A copy of the conversation so far: user and assistant turns. */
  history(): Turn[] {
    throw new RequestError(501, "TODO step 3: return the history");
  }

  /**
   * Step 3. Replace the conversation (an empty list clears it). 400 unless it is a list
   * of at most MAX_TURNS turns, each with role user or assistant and string content. A
   * user turn has at most MAX_MESSAGE characters; a reply may be longer.
   */
  replaceHistory(_messages: unknown): Turn[] {
    throw new RequestError(501, "TODO step 3: replace the history");
  }

  /**
   * Step 2. Check the request now, throwing RequestError 400 for a missing, blank or
   * over-long message or a non-boolean thinkHarder, then return the stream:
   * start {provider, model, reasoningEffort}, a delta {text} per text chunk, then done
   * (see DoneData) or, if the provider fails, error {message}. Send the system prompt,
   * the history and the new message to the provider chosen now (buildProvider, with the
   * connection's transport and key; in local-only mode wrap the transport in localOnly),
   * passing the chosen model, the effort and the signal. Add the user turn and the reply
   * to the history only when the reply completes, then keep only the newest MAX_TURNS
   * turns by dropping the oldest pairs (two turns at a time). If the signal aborts, end
   * the stream quietly: no error event, nothing kept.
   */
  chat(_request: ChatRequest): AsyncIterable<ChatEvent> {
    throw new RequestError(501, "TODO step 2: stream a reply");
  }
}
