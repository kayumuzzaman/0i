import { readFileSync } from "node:fs";

export type Effort = "none" | "low" | "medium" | "high";
export type Thresholds = { low: number; medium: number; high: number };

/** The complexity (0 to 1) at which each effort level starts. */
export const DEFAULTS: Thresholds = { low: 0.2, medium: 0.5, high: 0.8 };

/** Routes a complexity score to the highest level whose threshold it reaches. */
export function route(
  complexity: number,
  thresholds: Thresholds = DEFAULTS,
): Effort {
  if (!Number.isFinite(complexity) || complexity < 0 || complexity > 1) {
    throw new Error("complexity must be a number from 0 to 1");
  }
  if (complexity >= thresholds.high) return "high";
  if (complexity >= thresholds.medium) return "medium";
  if (complexity >= thresholds.low) return "low";
  return "none";
}

/**
 * Loads the router's thresholds from a JSON config file such as router.json:
 *   { "thresholds": { "low": 0.2, "medium": 0.5, "high": 0.8 } }
 *
 * Throws an Error unless low, medium and high are all numbers with
 * 0 <= low <= medium <= high <= 1.
 */
export function loadThresholds(path: string): Thresholds {
  const config: unknown = JSON.parse(readFileSync(path, "utf8"));
  const t = (config as { thresholds?: unknown } | null)?.thresholds as
    | Record<string, unknown>
    | null
    | undefined;
  const values = [t?.low, t?.medium, t?.high];
  if (!values.every((v): v is number => typeof v === "number")) {
    throw new Error("low, medium and high must all be numbers");
  }
  const [low, medium, high] = values;
  if (!(0 <= low && low <= medium && medium <= high && high <= 1)) {
    throw new Error("thresholds must satisfy 0 <= low <= medium <= high <= 1");
  }
  return { low, medium, high };
}
