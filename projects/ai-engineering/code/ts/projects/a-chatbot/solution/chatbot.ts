/**
 * Project A reference solution: the chatbot service behind the HTTP API.
 *
 * ChatService holds the state of one conversation (the history, the chosen provider and
 * model, local-only mode) and turns one user message into a stream of app events:
 * "start", then "delta" text pieces, then exactly one "done" or "error". app.ts sends
 * those events to the browser as server-sent events.
 */
import {
  acceptsEffort,
  buildProvider,
  type Connections,
  type Effort,
  isLocal,
  localOnly,
  type Message,
  PROVIDERS,
  type Provider,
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
 * How many characters a message has. Count code points, not UTF-16 code units, so an
 * emoji counts once: the Python backend counts code points too, and both backends serve
 * the same API, so "8,000 characters" has to mean the same thing in both tracks.
 */
export function messageLength(message: string): number {
  return [...message].length;
}

// #region effort
/**
 * Think harder maps onto Chapter 8's effort ladder. On: "high". Off: no setting at all, so
 * each model keeps its own default. Models that take no effort setting get it dropped by
 * Chapter 7's acceptedSettings and listed in droppedSettings.
 */
export function effortFor(thinkHarder: boolean): Effort | undefined {
  return thinkHarder ? "high" : undefined;
}
// #endregion effort

export type ServiceOptions = {
  connections: Connections;
  /** Start in local-only mode and refuse to leave it (LOCAL_ONLY=1). */
  lockLocalOnly?: boolean;
  entries?: ProviderEntry[];
};

export class ChatService {
  private readonly entries: ProviderEntry[];
  private readonly connections: Connections;
  private readonly locked: boolean;
  private turns: Turn[] = [];
  /** The selected provider. Protected so a subclass can set up a state the API forbids. */
  protected entry: ProviderEntry;
  private model: string;
  /** Local-only mode. Protected so a subclass can set up a state the API forbids. */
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

  // #region providers
  providers(): ProvidersView {
    return {
      mode: this.connections.mode,
      provider: this.entry.id,
      model: this.model,
      localOnly: this.local,
      localOnlyLocked: this.locked,
      providers: this.entries
        .filter((e) => !this.local || isLocal(e))
        .map((e) => ({
          id: e.id,
          label: e.label,
          local: isLocal(e),
          available: this.connections.available(e),
          models: e.models.map((id) => ({ id, effort: acceptsEffort(id) })),
        })),
    };
  }

  select(change: Selection): ProvidersView {
    if (change.localOnly !== undefined) {
      if (typeof change.localOnly !== "boolean") {
        throw new RequestError(400, "localOnly must be true or false");
      }
      if (this.locked && !change.localOnly) {
        throw new RequestError(
          409,
          "the server was started with LOCAL_ONLY=1; local-only mode stays on",
        );
      }
    }
    const local = (change.localOnly as boolean | undefined) ?? this.local;
    let entry = this.entry;
    if (change.provider !== undefined) {
      const found = this.entries.find((e) => e.id === change.provider);
      if (!found) {
        throw new RequestError(
          400,
          `unknown provider ${JSON.stringify(change.provider)}`,
        );
      }
      entry = found;
    } else if (local && !isLocal(entry)) {
      // Turning local-only on moves a hosted choice to the first local provider.
      entry = this.entries.find(isLocal) ?? entry;
    }
    if (local && !isLocal(entry)) {
      throw new RequestError(
        403,
        `local-only mode: ${entry.id} is a hosted provider`,
      );
    }
    if (!this.connections.available(entry)) {
      throw new RequestError(
        400,
        `${entry.id} is not available: set ${entry.keyEnv} for a live run`,
      );
    }
    let model = entry === this.entry ? this.model : (entry.models[0] as string);
    if (change.model !== undefined) {
      if (
        typeof change.model !== "string" ||
        !entry.models.includes(change.model)
      ) {
        throw new RequestError(
          400,
          `unknown model ${JSON.stringify(change.model)} for ${entry.id}`,
        );
      }
      model = change.model;
    }
    this.local = local;
    this.entry = entry;
    this.model = model;
    return this.providers();
  }
  // #endregion providers

  // #region history
  history(): Turn[] {
    return this.turns.map((t) => ({ ...t }));
  }

  /** POST /api/history: replace the conversation (an empty list clears it). */
  replaceHistory(messages: unknown): Turn[] {
    if (!Array.isArray(messages) || messages.length > MAX_TURNS) {
      throw new RequestError(
        400,
        `messages must be a list of at most ${MAX_TURNS} turns`,
      );
    }
    const turns: Turn[] = [];
    for (const m of messages as unknown[]) {
      const { role, content } = (m ?? {}) as Record<string, unknown>;
      if (
        (role !== "user" && role !== "assistant") ||
        typeof content !== "string"
      ) {
        throw new RequestError(
          400,
          "each message needs role user or assistant and string content",
        );
      }
      // Only what a user types has a limit: a model's reply may be longer than that.
      if (role === "user" && messageLength(content) > MAX_MESSAGE) {
        throw new RequestError(
          400,
          `message is longer than ${MAX_MESSAGE} characters`,
        );
      }
      turns.push({ role, content });
    }
    this.turns = turns;
    return this.history();
  }
  // #endregion history

  // #region chat
  /**
   * Check the request now (so the HTTP layer can answer 400 before any stream starts),
   * then return the stream. The turn joins the history only when the reply completes.
   */
  chat(request: ChatRequest): AsyncIterable<ChatEvent> {
    const { message, thinkHarder = false } = request;
    if (typeof message !== "string" || message.trim() === "") {
      throw new RequestError(400, "message must be a non-empty string");
    }
    if (messageLength(message) > MAX_MESSAGE) {
      throw new RequestError(
        400,
        `message is longer than ${MAX_MESSAGE} characters`,
      );
    }
    if (typeof thinkHarder !== "boolean") {
      throw new RequestError(400, "thinkHarder must be true or false");
    }
    const entry = this.entry;
    if (this.local && !isLocal(entry)) {
      throw new RequestError(403, `local-only mode: ${entry.id} is hosted`);
    }
    const provider = this.provider(entry);
    const effort = effortFor(thinkHarder);
    const turn: Turn = { role: "user", content: message };
    const messages: Message[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...this.turns,
      turn,
    ];
    return this.stream(
      provider,
      entry.id,
      this.model,
      messages,
      turn,
      effort,
      request.signal,
    );
  }

  private provider(entry: ProviderEntry): Provider {
    const transport = this.connections.transport(entry);
    let key: string | undefined;
    try {
      key = this.connections.key(entry);
    } catch (error) {
      throw new RequestError(503, (error as Error).message);
    }
    // Defence in depth: in local-only mode even the transport refuses a remote host.
    return buildProvider(
      entry,
      this.local ? localOnly(transport) : transport,
      key,
    );
  }

  private async *stream(
    provider: Provider,
    providerId: string,
    model: string,
    messages: Message[],
    turn: Turn,
    effort: Effort | undefined,
    signal: AbortSignal | undefined,
  ): AsyncIterable<ChatEvent> {
    const reasoningEffort = effort ?? null;
    yield {
      event: "start",
      data: { provider: providerId, model, reasoningEffort },
    };
    let text = "";
    try {
      for await (const chunk of provider.streamChat(messages, {
        model,
        ...(effort ? { reasoningEffort: effort } : {}),
        ...(signal ? { signal } : {}),
      })) {
        if (chunk.type === "text") {
          text += chunk.text;
          yield { event: "delta", data: { text: chunk.text } };
        } else if (chunk.type === "done") {
          const r = chunk.result;
          this.turns.push(turn, { role: "assistant", content: text });
          // Keep the newest MAX_TURNS turns: drop the oldest pairs (a question and its
          // answer) first, so the history, and what the provider is sent, stays bounded.
          while (this.turns.length > MAX_TURNS) this.turns.splice(0, 2);
          yield {
            event: "done",
            data: {
              provider: providerId,
              model: r.model,
              reasoningEffort,
              droppedSettings: r.droppedSettings,
              stopReason: r.stopReason,
              providerStopReason: r.providerStopReason,
              usage: r.usage,
            },
          };
        }
      }
    } catch (error) {
      if (signal?.aborted) return; // the client left: nobody to tell
      yield { event: "error", data: { message: (error as Error).message } };
    }
  }
  // #endregion chat
}
