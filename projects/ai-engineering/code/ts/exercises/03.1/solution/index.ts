/**
 * The readiness weights from the Chapter 3 lab, and the score they produce.
 *
 * This code works. YOUR CHANGE: your team has decided that an agent's pull
 * request reaching main without a static-analysis gate is its biggest risk.
 * Raise the "ci-static-analysis" weight from 10 to 30 and leave every other
 * weight alone. The weights then total 120, and the score is still a 0-100
 * share: a repository that passes only the CI gate scores round(100 * 30 / 120)
 * = 25.
 *
 * Contract (the tests check exactly this): weightedScore returns
 * Math.round(100 * passed weight / total weight), counts a repeated id once,
 * and throws an Error whose message contains "unknown check" for an id that is
 * not in WEIGHTS.
 */
export const WEIGHTS: Readonly<Record<string, number>> = {
  "agents-md": 20,
  "claude-md-imports-agents": 5,
  "test-command": 15,
  "lint-command": 10,
  "typecheck-command": 10,
  "reproducible-env": 10,
  "agent-skill": 10,
  "agent-hook": 10,
  "ci-static-analysis": 30,
};

export function weightedScore(passed: Iterable<string>): number {
  const ids = new Set(passed);
  for (const id of ids)
    if (!Object.hasOwn(WEIGHTS, id)) throw new Error(`unknown check: ${id}`);
  const weights = Object.entries(WEIGHTS);
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  const earned = weights.reduce(
    (sum, [id, w]) => sum + (ids.has(id) ? w : 0),
    0,
  );
  return Math.round((100 * earned) / total);
}
