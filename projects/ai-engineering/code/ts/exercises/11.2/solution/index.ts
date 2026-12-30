/**
 * Exercise 11.2 · a forgetting rule — the reference solution.
 *
 * The TypeScript twin lives in ``code/py/exercises/11.2/solution/index.ts`` and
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

/** An ISO date as UTC midnight, in milliseconds. */
function parseDate(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const time = match ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  // Some engines read 2026-02-31 as 3 March, so check that the date survives.
  if (
    Number.isNaN(time) ||
    !new Date(time).toISOString().startsWith(`${value}T`)
  ) {
    throw new RangeError(`not an ISO date: ${value}`);
  }
  return time;
}

/**
 * The number of days between two ISO dates, ``later`` minus ``earlier``: negative when
 * ``later`` comes first. Both are UTC midnight, and every UTC day has the same length.
 */
export function daysBetween(earlier: string, later: string): number {
  return Math.round((parseDate(later) - parseDate(earlier)) / 86_400_000);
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
 * Recall the facts about a user that match a query, and age the old ones out.
 */
export function recallWithAging(
  memories: Memory[],
  userId: string,
  query: string,
  today: string,
  maxAgeDays: number,
): RecallResult {
  if (!Number.isFinite(maxAgeDays) || maxAgeDays < 0) {
    throw new RangeError(
      "the maximum age must be a nonnegative number of days",
    );
  }
  const wanted = words(query);
  const matching = memories.filter(
    (memory) =>
      memory.userId === userId &&
      wanted.every((word) => words(memory.text).includes(word)),
  );
  const kept: Memory[] = [];
  const agedOut: AgedOut[] = [];
  for (const memory of matching) {
    const age = daysBetween(memory.createdAt, today);
    if (age > maxAgeDays) {
      agedOut.push({
        id: memory.id,
        text: memory.text,
        reason: `older than ${maxAgeDays} days`,
      });
      continue;
    }
    kept.push(memory);
  }
  // Newest first; within one date, the later one remembered first. The sort is
  // stable, so reversing the ties first gives the later memory first.
  kept.reverse();
  kept.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { memories: kept, agedOut };
}
