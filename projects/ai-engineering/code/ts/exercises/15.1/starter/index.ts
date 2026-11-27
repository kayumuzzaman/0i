/**
 * Exercise 15.1 (warm-up): plant a document the user may not see.
 *
 * Add one document to a candidate list that the reader may not read, and
 * watch the shared access filter drop it — and say *why* it dropped it.
 *
 * The filter itself is not yours to write: `applyAccessFilter` is the shared
 * layer's one rule (deny by default: same tenant, and at least one shared
 * access group), and this exercise calls it rather than re-implementing it.
 * YOUR CHANGE is the *log*: for every candidate the filter drops, say which
 * part of the rule it failed.
 *
 * YOUR TASK: implement `filterWithLog`.
 */
import type {
  AccessFilterOptions,
  ScoredId,
} from "../../../shared/retrieval/index.ts";

/** Why one candidate was kept or dropped. */
export type AccessLogEntry = {
  /** The candidate's id. */
  id: string;
  /** Whether the filter kept it. */
  kept: boolean;
  /**
   * Why: `"allowed"` when kept, and one of `"no_permissions"` (the
   * candidate carries no tenant or no groups), `"wrong_tenant"` or
   * `"no_shared_group"` when dropped.
   */
  reason: "allowed" | "no_permissions" | "wrong_tenant" | "no_shared_group";
};

/** What `filterWithLog` returns. */
export type AccessFilterResult = {
  /** The candidates the filter kept, in their original order. */
  kept: ScoredId[];
  /** One log entry per candidate, kept or dropped. */
  log: AccessLogEntry[];
};

/**
 * Apply the shared access filter, and log why each candidate was kept or
 * dropped.
 *
 * The *decision* comes from `applyAccessFilter` alone: a candidate is in
 * `result.kept` exactly when the shared filter kept it. The log only
 * explains that decision; it never overrides it.
 */
export function filterWithLog(
  _candidates: ScoredId[],
  _groups: string[],
  _options: AccessFilterOptions = {},
): AccessFilterResult {
  throw new Error("Implement filterWithLog");
}
