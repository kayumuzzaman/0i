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

/** An ISO date, as the year, the month and the day. */
function parseDate(value: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new RangeError(`not an ISO date: ${value}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new RangeError(`not an ISO date: ${value}`);
  }
  return { year, month, day };
}

/**
 * The number of days between two ISO dates, ``later`` minus ``earlier``.
 *
 * The arithmetic is the one everybody writes by hand: count the days from the
 * start of the year, take the difference, and add one year for every leap year
 * in between.
 */
export function daysBetween(earlier: string, later: string): number {
  const from = parseDate(earlier);
  const to = parseDate(later);
  const days = (year: number, month: number, day: number): number => {
    const lengths = [
      31,
      isLeap(year) ? 29 : 28,
      31,
      30,
      31,
      30,
      31,
      31,
      30,
      31,
      30,
      31,
    ];
    let total = day - 1;
    for (let index = 0; index < month - 1; index += 1) {
      total += lengths[index] as number;
    }
    return total;
  };
  const yearDays = (year: number): number => (isLeap(year) ? 366 : 365);
  let total =
    days(to.year, to.month, to.day) - days(from.year, from.month, from.day);
  for (let year = from.year; year < to.year; year += 1) {
    total += yearDays(year);
  }
  return total;
}

/** Whether a year is a leap year in the Gregorian calendar. */
function isLeap(year: number): boolean {
  if (year % 4 !== 0) return false;
  if (year % 100 !== 0) return true;
  return year % 400 === 0;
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
