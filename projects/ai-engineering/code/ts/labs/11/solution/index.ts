/**
 * Lab 11 · context engineering and memory — the reference solution.
 *
 * The three pieces:
 *
 * 1. `MemoryStore` — remembers facts about a user across sessions, recalls the
 *    ones that match a query, and forgets one on request. The solution writes
 *    the facts to a JSON file, so a fact remembered in one session is still
 *    there in the next: that is the on-device memory of the chapter.
 * 2. `packContext` — fits a set of context sources into a token budget, and
 *    says what it dropped and why.
 * 3. `compact` — summarises older turns and keeps the recent ones verbatim.
 *
 * The token count is the shared one from `code/ts/shared/prompts/builder.ts`:
 * `estimateTokens(text) = ceil(utf8 bytes / 4)`. There is no second counter
 * anywhere in this file. The Python twin lives in
 * `code/py/labs/11/solution/index.py` and the two agree name for name and
 * value for value.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  buildPrompt,
  estimateTokens,
  type PromptParts,
} from "../../../shared/prompts/index.ts";

/** The kinds of memory a fact can have. */
export type MemoryKind = "episodic" | "semantic" | "procedural";

/** The three kinds, in the order the chapter lists them. */
export const MEMORY_KINDS: readonly MemoryKind[] = [
  "episodic",
  "semantic",
  "procedural",
];

/** One remembered fact. */
export type Memory = {
  /** The fact's identifier. `remember` gives it one; `forget` takes it. */
  id: string;
  /** Who the fact is about. */
  userId: string;
  /** The fact itself, as one sentence. */
  text: string;
  /** Which kind of memory it is. */
  kind: MemoryKind;
  /** When the fact was remembered, as an ISO date such as "2026-11-21". */
  createdAt: string;
};

/** What `recall` gives back. */
export type RecallResult = {
  /** The facts that matched, newest first. */
  memories: Memory[];
  /**
   * Facts that matched but were aged out by a forgetting rule, with the reason.
   * Empty when no rule applied.
   */
  agedOut: { id: string; text: string; reason: string }[];
};

/** One thing the model could be told. */
export type ContextSource = {
  /** A short name, used in the drop reasons. */
  id: string;
  /** Where the text came from: "profile", "history", "retrieval", "tool", "document". */
  origin: string;
  /** The text itself. */
  text: string;
  /**
   * How important this source is. Higher survives longer when the budget is
   * tight. A source with the same priority is kept in the order it was given.
   */
  priority: number;
  /**
   * True when the source must never be dropped, such as the user's question.
   *
   * The packer cannot keep a required source that does not fit: the budget
   * is a promise. So a required source that does not fit is **reported** in
   * `dropped` with the reason `"required"`, and never dropped silently like
   * an ordinary source. The caller learns that the window was too small for
   * something that mattered.
   */
  required?: boolean;
};

/** How the packer should behave when the budget runs out. */
export type PackPolicy = {
  /**
   * What to drop first when the budget is exhausted.
   * - "priority" (the default): the lowest priority goes first.
   * - "given": the sources are tried in the order they were passed in, so the
   *   earliest one goes first.
   */
  order?: "priority" | "given";
  /**
   * How many tokens to leave free, so a reply still fits. The default is 0.
   */
  reserve?: number;
  /**
   * The task line of the system section. The default is
   * "Answer using only the context below, and say when the context is not
   * enough." The role line is fixed.
   */
  system?: string;
};

/** One source that made it into the window. */
export type PackedItem = {
  id: string;
  origin: string;
  text: string;
  tokens: number;
};

/**
 * Why a source did not make it into the window.
 *
 * - `"budget"`: it did not fit the budget.
 * - `"reserve"`: it would have fitted the budget, but not the budget minus
 *   the reserve.
 * - `"required"`: it was marked `required`, and the window was too small for
 *   it. The packer cannot keep a required source that does not fit, so it
 *   reports it instead of dropping it silently.
 */
export type DropReason = "budget" | "reserve" | "required";

/** One source that did not make it into the window, and why. */
export type DroppedItem = {
  id: string;
  origin: string;
  text: string;
  tokens: number;
  /** Why it was dropped: "budget", "reserve" or "required". */
  reason: DropReason;
};

/** The result of packing context. */
export type PackResult = {
  /** The sources that fit, in the order they were packed. */
  packed: PackedItem[];
  /** The sources that did not fit, each with a reason. */
  dropped: DroppedItem[];
  /** The total tokens of `packed` plus the system section's tokens. */
  tokens: number;
  /** The budget that was given, in tokens. */
  budget: number;
  /** The system section, built by the shared prompt builder. */
  system: string;
};

/** One turn of a conversation. */
export type Message = {
  role: "user" | "assistant";
  text: string;
};

/** The result of compacting a conversation. */
export type CompactResult = {
  /** The messages that are kept, newest last. A summary comes first. */
  messages: Message[];
  /** The summary of the older turns, or null when nothing was summarised. */
  summary: string | null;
  /** The tokens of the kept messages plus the summary, counted with `estimateTokens`. */
  tokens: number;
  /** How many older messages were dropped or summarised. */
  dropped: number;
};

/** The role line every system section carries. */
export const SYSTEM_ROLE = "You are a careful assistant.";

/** The task line a system section carries when the policy does not give one. */
export const DEFAULT_SYSTEM_TASK =
  "Answer using only the context below, and say when the context is not enough.";

/** Today's date as "YYYY-MM-DD", from the system clock. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** How the store is set up. */
export type MemoryStoreOptions = {
  /**
   * Where to persist the facts. When it is absent the store keeps everything
   * in memory and forgets it when the process ends.
   */
  path?: string;
  /**
   * The clock, returning an ISO date such as "2026-11-21". The default is
   * today's date. Tests pass a fixed clock; so does the lab's recorded run.
   */
  now?: () => string;
};

/** What is written to the store's file. */
type StoreFile = {
  /** The memories, in the order they were remembered. */
  memories: Memory[];
  /** How many memories have ever been remembered; the next id is `mem-<n+1>`. */
  counter: number;
};

/**
 * A store of facts about users.
 *
 * The facts live in one JSON file when a path is given, so a fact remembered
 * in one session is still there in the next. That file is the smallest
 * possible version of the "on-device memory" the chapter talks about: the
 * application owns the storage, and the model only ever sees the facts the
 * application chooses to put in front of it.
 */
export class MemoryStore {
  /** Where the facts are persisted, when the store persists at all. */
  readonly path?: string;
  /** The clock. */
  readonly now: () => string;
  /** Every memory, in the order it was remembered. */
  private memories: Memory[] = [];
  /** How many memories have ever been remembered. */
  private counter = 0;

  constructor(options: MemoryStoreOptions = {}) {
    this.path = options.path;
    this.now = options.now ?? today;
    if (this.path) this.load();
  }

  /** Read the facts back from the file, when there is one. */
  private load(): void {
    if (!this.path) return;
    let raw: string;
    try {
      raw = readFileSync(this.path, "utf8");
    } catch {
      return; // no file yet: an empty store
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`memory store at ${this.path} is not valid JSON`);
    }
    const file = parsed as Partial<StoreFile>;
    if (!Array.isArray(file.memories)) {
      throw new Error(`memory store at ${this.path} has no memories`);
    }
    this.memories = file.memories.map((memory) => ({ ...memory }));
    this.counter =
      typeof file.counter === "number" ? file.counter : this.memories.length;
  }

  /** Write the facts to the file, when there is one. */
  private save(): void {
    if (!this.path) return;
    const file: StoreFile = { memories: this.memories, counter: this.counter };
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, `${JSON.stringify(file, null, 2)}\n`, "utf8");
  }

  /**
   * Remember a fact about a user.
   *
   * The id is `mem-1`, `mem-2`, ... in the order the facts were remembered, so
   * the lab's recorded run prints the same ids every time.
   */
  remember(userId: string, fact: string, kind: MemoryKind): Memory {
    if (typeof fact !== "string" || fact.trim().length === 0) {
      throw new Error("a memory needs a nonblank fact");
    }
    if (!MEMORY_KINDS.includes(kind)) {
      throw new Error(
        `a memory kind must be one of ${MEMORY_KINDS.join(", ")}; got ${String(kind)}`,
      );
    }
    this.counter += 1;
    const memory: Memory = {
      id: `mem-${this.counter}`,
      userId,
      text: fact.trim(),
      kind,
      createdAt: this.now(),
    };
    this.memories.push(memory);
    this.save();
    return { ...memory };
  }

  /**
   * Recall the facts about a user that match a query.
   *
   * The query and the fact are compared word by word: both are lowercased,
   * every character that is not a letter or a digit is removed, and the fact
   * matches when every word of the query is one of the fact's words. An empty
   * query matches everything.
   */
  recall(userId: string, query: string): RecallResult {
    const wanted = words(query);
    const matching = this.memories.filter(
      (memory) =>
        memory.userId === userId &&
        wanted.every((word) => words(memory.text).includes(word)),
    );
    return { memories: this.sorted(matching), agedOut: [] };
  }

  /**
   * Forget one fact. Returns true when a memory was removed.
   */
  forget(userId: string, factId: string): boolean {
    const index = this.memories.findIndex(
      (memory) => memory.id === factId && memory.userId === userId,
    );
    if (index === -1) return false;
    this.memories.splice(index, 1);
    this.save();
    return true;
  }

  /**
   * List every memory for a user, newest first.
   */
  list(userId: string): Memory[] {
    return this.sorted(
      this.memories.filter((memory) => memory.userId === userId),
    );
  }

  /** The memories, newest first: a later date first, and within one date the later one remembered first. */
  private sorted(memories: Memory[]): Memory[] {
    return memories
      .map((memory, index) => ({ memory, index }))
      .sort(
        (a, b) =>
          b.memory.createdAt.localeCompare(a.memory.createdAt) ||
          b.index - a.index,
      )
      .map(({ memory }) => ({ ...memory }));
  }
}

/** The words of a text: lowercased, without the characters that are not letters or digits. */
function words(text: string): string[] {
  if (typeof text !== "string") return [];
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((word) => word.length > 0);
}

/**
 * Fit context sources into a token budget.
 *
 * The arithmetic, which the checkpoint tests pin:
 *
 * - The system section is built with the shared prompt builder, so its token
 *   count comes from the shared `estimateTokens`.
 * - Every source's own token count is `estimateTokens(source.text)`.
 * - The window starts at the system section's token count.
 * - The effective budget is `budget - reserve`.
 * - Sources are tried in descending priority; ties keep their given order.
 *   With `order: "given"` they are tried in the given order instead.
 * - A source is packed when `tokensUsed + source.tokens <= effectiveBudget`.
 * - A source that does not fit is dropped with the reason "budget"; a source
 *   that would fit only by eating into the reserve is dropped with the reason
 *   "reserve".
 * - A source marked `required` that does not fit is reported with the reason
 *   "required": the packer cannot keep it without breaking the budget, so the
 *   caller is told that something that mattered did not make it in.
 * - `result.tokens` is the system section's tokens plus the packed items'
 *   tokens. `result.budget` is the budget that was given, not the effective
 *   one.
 */
export function packContext(
  sources: ContextSource[],
  budget: number,
  policy: PackPolicy = {},
): PackResult {
  if (!Array.isArray(sources)) {
    throw new Error("packContext needs an array of sources");
  }
  if (typeof budget !== "number" || !Number.isFinite(budget) || budget < 0) {
    throw new Error("the budget must be a nonnegative number of tokens");
  }
  const reserve = policy.reserve ?? 0;
  if (typeof reserve !== "number" || !Number.isFinite(reserve) || reserve < 0) {
    throw new Error("the reserve must be a nonnegative number of tokens");
  }
  const effectiveBudget = budget - reserve;

  const systemParts: PromptParts = {
    role: SYSTEM_ROLE,
    task: policy.system ?? DEFAULT_SYSTEM_TASK,
  };
  const system = buildPrompt(systemParts);
  const systemTokens = system.tokens;

  const ordered = orderSources(sources, policy.order ?? "priority");
  const packed: PackedItem[] = [];
  const dropped: DroppedItem[] = [];
  let used = systemTokens;

  for (const source of ordered) {
    const tokens = estimateTokens(source.text);
    const item = {
      id: source.id,
      origin: source.origin,
      text: source.text,
      tokens,
    };
    if (used + tokens <= effectiveBudget) {
      packed.push(item);
      used += tokens;
      continue;
    }
    // A required source is reported too: the packer cannot keep it, but the
    // caller has to know that the window was too small for it. It gets its
    // own reason, so a required drop is never mistaken for an ordinary one.
    const reason: DropReason = source.required
      ? "required"
      : used + tokens <= budget && effectiveBudget < budget
        ? "reserve"
        : "budget";
    dropped.push({ ...item, reason });
  }

  return {
    packed,
    dropped,
    tokens: used,
    budget,
    system: system.text,
  };
}

/** The sources in the order the packer tries them. */
function orderSources(
  sources: ContextSource[],
  order: "priority" | "given",
): ContextSource[] {
  const indexed = sources.map((source, index) => ({ source, index }));
  if (order === "given") {
    return indexed
      .sort((a, b) => a.index - b.index)
      .map(({ source }) => source);
  }
  return indexed
    .sort((a, b) => b.source.priority - a.source.priority || a.index - b.index)
    .map(({ source }) => source);
}

/**
 * Compact a conversation so it fits a budget.
 *
 * - The most recent messages are kept verbatim until the budget runs out.
 * - The older messages are replaced by one summary message: a `user` message
 *   whose text is `Summary of earlier conversation: ` followed by the number
 *   of summarised messages and their first words.
 * - The summary comes first, then the kept messages.
 * - When everything fits, `summary` is null and the messages are returned
 *   unchanged.
 * - The summary is only kept when it is cheaper than the messages it replaces
 *   and when the budget can carry it. Otherwise the older messages are dropped
 *   and the summary is null.
 */
export function compact(messages: Message[], budget: number): CompactResult {
  if (!Array.isArray(messages)) {
    throw new Error("compact needs an array of messages");
  }
  if (typeof budget !== "number" || !Number.isFinite(budget) || budget < 0) {
    throw new Error("the budget must be a nonnegative number of tokens");
  }
  const costs = messages.map((message) => estimateTokens(message.text));
  const total = costs.reduce((a, b) => a + b, 0);
  if (total <= budget) {
    return {
      messages: messages.map((m) => ({ ...m })),
      summary: null,
      tokens: total,
      dropped: 0,
    };
  }

  // Keep the longest suffix of messages that fits.
  let used = 0;
  let firstKept = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const cost = costs[index] as number;
    if (used + cost > budget) break;
    used += cost;
    firstKept = index;
  }
  const kept = messages.slice(firstKept).map((m) => ({ ...m }));
  const older = messages.slice(0, firstKept);
  if (older.length === 0) {
    return { messages: kept, summary: null, tokens: used, dropped: 0 };
  }

  const olderTokens = costs.slice(0, firstKept).reduce((a, b) => a + b, 0);
  const summaryText = buildSummary(older);
  const summaryTokens = estimateTokens(summaryText);
  if (summaryTokens >= olderTokens || used + summaryTokens > budget) {
    // The summary would cost more than the turns it replaces, or the budget
    // cannot carry it: the older turns go.
    return {
      messages: kept,
      summary: null,
      tokens: used,
      dropped: older.length,
    };
  }
  const summaryMessage: Message = { role: "user", text: summaryText };
  const result: Message[] = [summaryMessage, ...kept];
  return {
    messages: result,
    summary: summaryText,
    tokens: estimateTokens(result.map((m) => m.text).join("\n")),
    dropped: older.length,
  };
}

/** The summary line for a set of older messages: their first words. */
function buildSummary(older: Message[]): string {
  const topics = older
    .slice(0, 12)
    .map((message) => words(message.text).slice(0, 3).join(" "))
    .filter((topic) => topic.length > 0)
    .join("; ");
  return topics.length > 0
    ? `Earlier conversation: ${topics}`
    : "Earlier conversation";
}
