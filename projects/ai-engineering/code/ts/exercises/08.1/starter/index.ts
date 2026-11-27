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
 * This starter works, but it ignores the file and always returns DEFAULTS, so
 * nobody can tune the router without editing code. YOUR CHANGE: read the file
 * and return its thresholds. Throw an Error (the wording is yours) unless
 * low, medium and high are all numbers with 0 <= low <= medium <= high <= 1.
 */
export function loadThresholds(path: string): Thresholds {
  void readFileSync; // you will need this
  void path;
  return DEFAULTS;
}
