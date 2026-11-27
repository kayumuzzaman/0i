/**
 * Exercise 11.3 · a context-isolation layer.
 *
 * A single memory store for every task is a leak waiting to happen. The chat
 * that handles invoices must not be able to read the facts the assistant
 * collected about a medical appointment, and the recruiter's assistant must
 * not see the developer's facts.
 *
 * This exercise is the **stretch** one: it asks you to build the isolation
 * layer itself, so the isolation is a property of the code rather than a
 * convention.
 *
 * YOUR TASK: implement ``MemoryScope``. The signatures and the error types are
 * fixed by the docstrings below and by the tests; the starter throws
 * an ``Error`` everywhere.
 *
 * The Python twin lives in ``code/py/exercises/11.3/starter/index.ts`` and the
 * two agree name for name and value for value.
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
};

/**
 * A store of facts, split into scopes.
 *
 * A scope is a ``userId`` **and** a task name. Two tasks never see each
 * other's facts, even for the same user.
 */
export class MemoryScope {
  /**
   * @param memories The facts to start with. The store copies them.
   */
  constructor(memories: Memory[] = []) {
    void memories;
    throw new Error("Implement exercise 11.3 MemoryScope");
  }

  /**
   * Remember a fact about a user, inside one task's scope.
   *
   * - ``scope`` is the task name, such as "invoices" or "recruiting". It must
   *   be a nonblank string: else raise ``RangeError``.
   * - ``userId`` must be a nonblank string: else raise ``RangeError``.
   * - ``fact`` must be a nonblank string: else raise ``RangeError``.
   * - ``kind`` must be "episodic", "semantic" or "procedural": else raise
   *   ``RangeError``.
   * - The returned memory has an id of the form ``mem-1``, ``mem-2``, ... in
   *   the order the facts were remembered across every scope, the given
   *   ``userId``, the trimmed ``fact`` as its ``text``, the ``kind``, a
   *   ``createdAt`` of ``2026-11-21``, and the ``scope`` it was stored under.
   */
  remember(scope: string, userId: string, fact: string, kind: string): Memory {
    void [scope, userId, fact, kind];
    throw new Error("Implement exercise 11.3 remember");
  }

  /**
   * Recall the facts inside one scope that match a query.
   *
   * - Only facts in that scope are considered: a fact stored under another
   *   scope is never returned, even when the user and the query match.
   * - The matching rule is Lab 11's: the query and the fact are compared word
   *   by word; both are lowercased, every character that is not a letter or a
   *   digit is removed, and the fact matches when every word of the query is
   *   one of the fact's words, in any order.
   * - An empty query recalls every fact in the scope for the user.
   * - The facts come back newest first: a later ``createdAt`` first, and
   *   within one date the later one remembered first.
   */
  recall(scope: string, userId: string, query: string): Memory[] {
    void [scope, userId, query];
    throw new Error("Implement exercise 11.3 recall");
  }

  /**
   * Forget one fact.
   *
   * - A fact may only be forgotten inside the scope it was stored under:
   *   forgetting it from another scope returns False.
   * - Returns True when a fact was removed, False when there was no such fact
   *   in that scope for that user.
   */
  forget(scope: string, userId: string, factId: string): boolean {
    void [scope, userId, factId];
    throw new Error("Implement exercise 11.3 forget");
  }

  /**
   * Every fact in one scope for one user, newest first.
   */
  list(scope: string, userId: string): Memory[] {
    void [scope, userId];
    throw new Error("Implement exercise 11.3 list");
  }

  /**
   * The scope names that hold at least one fact.
   *
   * The names come back sorted, so the list is the same every time.
   */
  scopes(): string[] {
    throw new Error("Implement exercise 11.3 scopes");
  }
}
