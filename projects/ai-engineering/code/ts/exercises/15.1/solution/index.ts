/**
 * Exercise 15.1, the reference solution: plant a document the user may not
 * see.
 *
 * `applyAccessFilter` makes the decision; this file only explains it.
 */
import {
  type AccessFilterOptions,
  applyAccessFilter,
  type ScoredId,
} from "../../../shared/retrieval/index.ts";

/** Why one candidate was kept or dropped. */
export type AccessLogEntry = {
  id: string;
  kept: boolean;
  reason: "allowed" | "no_permissions" | "wrong_tenant" | "no_shared_group";
};

/** What `filterWithLog` returns. */
export type AccessFilterResult = {
  kept: ScoredId[];
  log: AccessLogEntry[];
};

/**
 * Apply the shared access filter, and log why each candidate was kept or
 * dropped.
 */
export function filterWithLog(
  candidates: ScoredId[],
  groups: string[],
  options: AccessFilterOptions = {},
): AccessFilterResult {
  const kept = applyAccessFilter(candidates, groups, options);
  const keptIds = new Set(kept.map((candidate) => candidate.id));
  const granted = new Set(groups);
  const log: AccessLogEntry[] = candidates.map((candidate) => {
    if (keptIds.has(candidate.id)) {
      return { id: candidate.id, kept: true, reason: "allowed" };
    }
    const tenant = candidate.tenantId;
    const candidateGroups = candidate.accessGroups;
    if (tenant === undefined || candidateGroups === undefined) {
      return { id: candidate.id, kept: false, reason: "no_permissions" };
    }
    if (options.tenantId !== undefined && tenant !== options.tenantId) {
      return { id: candidate.id, kept: false, reason: "wrong_tenant" };
    }
    const needed = options.requiredGroups ?? candidateGroups;
    if (needed.length === 0 || !needed.some((group) => granted.has(group))) {
      return { id: candidate.id, kept: false, reason: "no_shared_group" };
    }
    // Should not be reachable: the shared filter and this explanation
    // disagreed. Treat it as a missing shared group rather than crash.
    return { id: candidate.id, kept: false, reason: "no_shared_group" };
  });
  return { kept, log };
}
