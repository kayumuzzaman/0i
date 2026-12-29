/**
 * Lab 11 · context engineering and memory.
 *
 * Three pieces, all offline and all pure enough to test:
 *
 * 1. `MemoryStore` — remembers facts about a user across sessions, recalls the
 *    ones that match a query, and forgets one on request.
 * 2. `packContext` — fits a set of context sources into a token budget, and
 *    says what it dropped and why.
 * 3. `compact` — summarises older turns and keeps the recent ones verbatim.
 *
 * YOUR TASK: implement the three. The signatures and the error types are
 * fixed by the docstrings below and by the checkpoint tests; the starter throws
 * an error everywhere.
 *
 * The token count is the shared one from `code/ts/shared/prompts/builder.ts`:
 * `estimateTokens(text) = ceil(utf8 bytes / 4)`. Use it; do not write a second
 * token counter. The Python twin lives in `code/py/labs/11/starter/index.py`
 * and the two agree name for name and value for value.
 */

/** The role line every system section carries. Given: the tests read it. */
export const SYSTEM_ROLE = "You are a careful assistant.";

/** The task line when the policy does not give one. Given: the tests read it. */
export const DEFAULT_SYSTEM_TASK =
  "Answer using only the context below, and say when the context is not enough.";

/** The kinds of memory a fact can have. */
export type MemoryKind = "episodic" | "semantic" | "procedural";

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
  /** True when the source must never be dropped, such as the user's question. */
  required?: boolean;
};

/** How the packer should behave when the budget runs out. */
export type PackPolicy = {
  /**
   * What to drop first when the budget is exhausted.
   * - "priority" (the default): the lowest priority goes first.
   * - "given": the sources are tried in the order they were passed in.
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

/** One source that did not make it into the window, and why. */
export type DroppedItem = {
  id: string;
  origin: string;
  text: string;
  tokens: number;
  /** Why it was dropped: "required", "reserve", or "budget". */
  reason: string;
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
  /** The messages that are kept verbatim, newest last. */
  messages: Message[];
  /** The summary of the older turns, or null when nothing was summarised. */
  summary: string | null;
  /** The tokens of the kept messages plus the summary, counted with `estimateTokens`. */
  tokens: number;
  /** How many older messages were dropped or summarised. */
  dropped: number;
};

/**
 * A store of facts about users.
 *
 * The starter keeps everything in memory. The solution writes to disk, so a
 * fact remembered in one session is still there in the next.
 */
export class MemoryStore {
  constructor(
    /** How the store is set up. */
    options: {
      /**
       * Where to persist the facts. When it is absent the store keeps
       * everything in memory. The starter ignores it.
       */
      path?: string;
      /**
       * The clock, returning an ISO date such as "2026-11-21". The default is
       * today's date.
       */
      now?: () => string;
    } = {},
  ) {
    void options;
  }

  /**
   * Remember a fact about a user.
   *
   * - `fact` must be a nonblank string: else throw an `Error`.
   * - `kind` must be "episodic", "semantic" or "procedural": else throw an `Error`.
   * - The returned memory has a new `id` of the form `mem-1`, `mem-2`, ... in
   *   the order the facts were remembered, the given `userId`, the trimmed
   *   `fact` as its `text`, the `kind`, and a `createdAt` of today's date
   *   (YYYY-MM-DD).
   * - Remembering the same fact twice stores two memories.
   */
  remember(_userId: string, _fact: string, _kind: MemoryKind): Memory {
    throw new Error("Implement MemoryStore.remember");
  }

  /**
   * Recall the facts about a user that match a query.
   *
   * - The query and the fact are compared word by word: both are lowercased,
   *   every character that is not a letter or a digit is removed, and the
   *   memory matches when every word of the query is one of the memory's
   *   words, in any order.
   * - An empty query recalls every memory for the user.
   * - The memories come back newest first (a later `createdAt` first; ties
   *   broken by the order they were remembered, newest first).
   * - No ageing rule applies yet; `agedOut` is always empty. Exercise 11.2
   *   adds one.
   */
  recall(_userId: string, _query: string): RecallResult {
    throw new Error("Implement MemoryStore.recall");
  }

  /**
   * Forget one fact.
   *
   * - Returns true when a memory with that id was removed.
   * - Returns false when no memory has that id, or the memory belongs to a
   *   different user.
   * - Forgetting a memory twice returns false the second time.
   */
  forget(_userId: string, _factId: string): boolean {
    throw new Error("Implement MemoryStore.forget");
  }

  /**
   * List every memory for a user, newest first. The same order as `recall`
   * with an empty query.
   */
  list(_userId: string): Memory[] {
    throw new Error("Implement MemoryStore.list");
  }
}

/**
 * Fit context sources into a token budget.
 *
 * The arithmetic, which the checkpoint tests pin:
 *
 * - The system section is built with the shared prompt builder
 *   (`buildPrompt` from `../../shared/prompts/index.ts`), so its token count
 *   comes from the shared `estimateTokens`.
 * - Every source's own token count is `estimateTokens(source.text)`.
 * - A source is packed when `tokensUsed + source.tokens <= effectiveBudget`,
 *   where `tokensUsed` starts at the system section's token count and the
 *   effective budget is `budget - reserve`.
 * - Sources are tried in descending priority; ties keep their given order.
 *   With `order: "given"` they are tried in the given order instead.
 * - A source that does not fit is dropped with the reason "budget"; a source
 *   that would fit only by eating into the reserve is dropped with the reason
 *   "reserve".
 * - `result.tokens` is the system section's tokens plus the packed items'
 *   tokens. `result.budget` is the budget that was given, not the effective
 *   one.
 *
 * The returned `packed` list holds the sources in the order they were packed.
 */
export function packContext(
  _sources: ContextSource[],
  _budget: number,
  _policy: PackPolicy = {},
): PackResult {
  throw new Error("Implement packContext");
}

/**
 * Compact a conversation so it fits a budget.
 *
 * - The most recent messages are kept verbatim until the budget runs out.
 * - The older messages are replaced by one summary message: a `user` message
 *   whose text is `Earlier conversation: ` followed by the first three words
 *   of each summarised message, separated by "; ".
 * - The summary comes first, then the kept messages.
 * - When everything fits, `summary` is null and the messages are returned
 *   unchanged.
 * - The summary is only kept when it is cheaper than the messages it replaces
 *   and when the budget can carry it. Otherwise the older messages are dropped
 *   and the summary is null. `result.dropped` counts the older messages that
 *   were summarised or dropped.
 * - `result.tokens` is `estimateTokens` of the kept messages' text joined by
 *   newlines, plus the summary when there is one.
 */
export function compact(_messages: Message[], _budget: number): CompactResult {
  throw new Error("Implement compact");
}
