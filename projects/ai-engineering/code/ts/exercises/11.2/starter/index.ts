/**
 * Exercise 11.2 · a forgetting rule.
 *
 * A memory that is never forgotten is a liability: the user asked you to
 * stop remembering something, or the fact is simply out of date. This exercise
 * adds the second half of memory management: an **ageing rule**.
 *
 * YOUR TASK: implement ``recallWithAging``. The signatures and the error types
 * are fixed by the docstrings below and by the tests; the starter throws
 * an ``Error`` everywhere.
 *
 * The rule is deliberately simple and deliberately honest: a fact older than
 * ``maxAgeDays`` is not returned in ``memories``; it is reported in ``agedOut``
 * with the reason ``"older than N days"``. Nothing is deleted — the fact is
 * still in the store, and a later ``forget`` still removes it.
 *
 * The Python twin lives in ``code/py/exercises/11.2/starter/index.ts`` and the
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

/** A fact that matched but was aged out by the forgetting rule. */
export type AgedOut = {
  /** The fact's identifier. */
  id: string;
  /** The fact itself. */
  text: string;
  /** Why it was aged out. */
  reason: string;
};

/** What the recall gives back. */
export type RecallResult = {
  /** The facts that matched and are still in date, newest first. */
  memories: Memory[];
  /** The facts that matched but were aged out, with the reason. */
  agedOut: AgedOut[];
};

/**
 * The number of days between two ISO dates, ``later`` minus ``earlier``.
 *
 * - Both dates are ``YYYY-MM-DD``. A date that is not in that form raises
 *   ``RangeError``.
 * - The result is negative when ``later`` is before ``earlier``.
 */
export function daysBetween(earlier: string, later: string): number {
  void [earlier, later];
  throw new Error("Implement exercise 11.2 daysBetween");
}

/**
 * Recall the facts about a user that match a query, and age the old ones out.
 *
 * - The matching rule is Lab 11's: the query and the fact are compared word
 *   by word; both are lowercased, every character that is not a letter or a
 *   digit is removed, and the fact matches when every word of the query is one
 *   of the fact's words, in any order.
 * - An empty query matches every fact for the user.
 * - ``maxAgeDays`` is how many days a fact may be old. It must be a
 *   nonnegative number: else raise ``RangeError``.
 * - A matching fact whose ``createdAt`` is **more than** ``maxAgeDays`` old
 *   (measured from ``today``) goes into ``agedOut``, not into ``memories``.
 *   The reason is ``"older than N days"``, where N is ``maxAgeDays``.
 * - A fact exactly ``maxAgeDays`` old is still in date.
 * - The facts in ``memories`` come back newest first. The facts in ``agedOut``
 *   keep the order they were remembered in.
 */
export function recallWithAging(
  memories: Memory[],
  userId: string,
  query: string,
  today: string,
  maxAgeDays: number,
): RecallResult {
  void [memories, userId, query, today, maxAgeDays];
  throw new Error("Implement exercise 11.2 recallWithAging");
}
