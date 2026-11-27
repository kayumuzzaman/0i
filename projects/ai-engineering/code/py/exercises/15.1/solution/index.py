"""Exercise 15.1, the reference solution: plant a document the user may not
see.

``apply_access_filter`` makes the decision; this file only explains it.
"""

from __future__ import annotations

from typing import Literal, TypedDict

from shared.retrieval import AccessFilterOptions, ScoredId, applyAccessFilter

Reason = Literal["allowed", "no_permissions", "wrong_tenant", "no_shared_group"]


class AccessLogEntry(TypedDict):
    """Why one candidate was kept or dropped."""

    id: str
    kept: bool
    reason: Reason


class AccessFilterResult(TypedDict):
    """What ``filter_with_log`` returns."""

    kept: list[ScoredId]
    log: list[AccessLogEntry]


def filterWithLog(
    candidates: list[ScoredId],
    groups: list[str],
    options: AccessFilterOptions | None = None,
) -> AccessFilterResult:
    """Apply the shared access filter, and log why each candidate was kept
    or dropped.
    """
    opts: AccessFilterOptions = options or {}
    kept = applyAccessFilter(candidates, groups, opts)
    kept_ids = {candidate["id"] for candidate in kept}
    tenant_id = opts.get("tenantId")

    log: list[AccessLogEntry] = []
    for candidate in candidates:
        if candidate["id"] in kept_ids:
            log.append({"id": candidate["id"], "kept": True, "reason": "allowed"})
            continue
        tenant = candidate.get("tenantId")
        candidate_groups = candidate.get("accessGroups")
        if tenant is None or candidate_groups is None:
            log.append(
                {"id": candidate["id"], "kept": False, "reason": "no_permissions"}
            )
            continue
        if tenant_id is not None and tenant != tenant_id:
            log.append(
                {"id": candidate["id"], "kept": False, "reason": "wrong_tenant"}
            )
            continue
        log.append(
            {"id": candidate["id"], "kept": False, "reason": "no_shared_group"}
        )
    return {"kept": kept, "log": log}
