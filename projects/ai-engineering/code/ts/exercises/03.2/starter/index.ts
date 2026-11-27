export type Finding = {
  kind: "api-key" | "github-token";
  start: number;
  end: number;
  preview: string;
};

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
export function findSecrets(_text: string): Finding[] {
  throw new Error("TODO: implement findSecrets");
}
