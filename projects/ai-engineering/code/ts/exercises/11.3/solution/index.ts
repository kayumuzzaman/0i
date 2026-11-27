/**
 * Exercise 11.3 · a context-isolation layer — the reference solution.
 *
 * The TypeScript twin lives in ``code/py/exercises/11.3/solution/index.ts`` and
 * the two agree name for name and value for value.
 */

/** One remembered fact. */
export type Memory = {
  /** The fact's identifier. */
  id: string;
  /** Who the fact is about. */
  userId: string;
  /** The fact itself, as one sentence. */
  text: string;
  /** Which kind of memory it is. */
  kind: string;
  /** When the fact was remembered, as an ISO date such as "2026-11-21". */
  createdAt: string;
  /** The scope the fact was stored under. */
  scope: string;
};

/** The kinds of memory a fact can have. */
const MEMORY_KINDS = ["episodic", "semantic", "procedural"];

/** The date the stored facts carry. The exercise fixes the clock. */
const FIXED_DATE = "2026-11-21";

/**
 * A store of facts, split into scopes.
 *
 * The scope is part of the key, not a filter applied afterwards: a lookup in
 * one scope never walks the other scopes' facts, so an isolation bug cannot
 * hide behind a careful filter.
 */
export class MemoryScope {
  /** Every fact, in the order it was remembered. */
  private readonly memories: Memory[] = [];
  /** How many facts have ever been remembered. */
  private counter = 0;

  constructor(memories: Memory[] = []) {
    for (const memory of memories) {
      this.counter += 1;
      this.memories.push({
        id: memory.id ?? `mem-${this.counter}`,
        userId: memory.userId,
        text: memory.text,
        kind: memory.kind,
        createdAt: memory.createdAt ?? FIXED_DATE,
        scope: memory.scope,
      });
    }
  }

  /**
   * Remember a fact about a user, inside one task's scope.
   */
  remember(scope: string, userId: string, fact: string, kind: string): Memory {
    if (typeof scope !== "string" || scope.trim().length === 0) {
      throw new RangeError("a scope must be a nonblank name");
    }
    if (typeof userId !== "string" || userId.trim().length === 0) {
      throw new RangeError("a user id must be a nonblank string");
    }
    if (typeof fact !== "string" || fact.trim().length === 0) {
      throw new RangeError("a memory needs a nonblank fact");
    }
    if (!MEMORY_KINDS.includes(kind)) {
      throw new RangeError(
        `a memory kind must be one of ${MEMORY_KINDS.join(", ")}; got ${kind}`,
      );
    }
    this.counter += 1;
    const memory: Memory = {
      id: `mem-${this.counter}`,
      userId,
      text: fact.trim(),
      kind,
      createdAt: FIXED_DATE,
      scope,
    };
    this.memories.push(memory);
    return { ...memory };
  }

  /**
   * Recall the facts inside one scope that match a query.
   */
  recall(scope: string, userId: string, query: string): Memory[] {
    const wanted = words(query);
    const matching = this.memories.filter(
      (memory) =>
        memory.scope === scope &&
        memory.userId === userId &&
        wanted.every((word) => words(memory.text).includes(word)),
    );
    return this.sorted(matching);
  }

  /**
   * Forget one fact, inside the scope it was stored under.
   */
  forget(scope: string, userId: string, factId: string): boolean {
    const index = this.memories.findIndex(
      (memory) =>
        memory.id === factId &&
        memory.scope === scope &&
        memory.userId === userId,
    );
    if (index === -1) return false;
    this.memories.splice(index, 1);
    return true;
  }

  /**
   * Every fact in one scope for one user, newest first.
   */
  list(scope: string, userId: string): Memory[] {
    return this.sorted(
      this.memories.filter(
        (memory) => memory.scope === scope && memory.userId === userId,
      ),
    );
  }

  /**
   * The scope names that hold at least one fact, sorted.
   */
  scopes(): string[] {
    return [...new Set(this.memories.map((memory) => memory.scope))].sort();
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
