export type Finding = {
  kind: "api-key" | "github-token";
  start: number;
  end: number;
  preview: string;
};

const PATTERNS = [
  ["api-key", /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}/g],
  ["github-token", /(?<![A-Za-z0-9_])ghp_[A-Za-z0-9]{30,}/g],
] as const;

/**
 * Flag secrets in text an agent produced (a diff, a log, a chat reply).
 *
 * Rules (the tests check exactly these):
 * - "api-key": `sk-` followed by at least 20 characters from A-Z, a-z, 0-9,
 *   `_` and `-`. The match takes the whole run of those characters.
 * - "github-token": `ghp_` followed by at least 30 characters from A-Z, a-z
 *   and 0-9. The match takes the whole run.
 * - A match counts only at the start of the text or after a character that
 *   could not be part of it (for api-key, not A-Z a-z 0-9 _ -; for
 *   github-token, not A-Z a-z 0-9 _). So "desk-...", "my-sk-..." and "sk-learn" are prose.
 * - start and end are string indexes with text.slice(start, end) equal to the
 *   match; findings are sorted by start.
 * - preview is the first 6 characters of the match followed by "…", so a
 *   report never repeats the secret.
 * Lengths are this book's heuristic, not a vendor specification.
 */
export function findSecrets(text: string): Finding[] {
  const found: Finding[] = [];
  for (const [kind, pattern] of PATTERNS)
    for (const m of text.matchAll(pattern))
      found.push({
        kind,
        start: m.index,
        end: m.index + m[0].length,
        preview: `${m[0].slice(0, 6)}…`,
      });
  return found.sort((a, b) => a.start - b.start);
}
