"""Exercise 15.1 (warm-up): plant a document the user may not see.

Add one document to a candidate list that the reader may not read, and
watch the shared access filter drop it -- and say *why* it dropped it.

The filter itself is not yours to write: ``apply_access_filter`` is the
shared layer's one rule (deny by default: same tenant, and at least one
shared access group), and this exercise calls it rather than
re-implementing it. YOUR CHANGE is the *log*: for every candidate the
filter drops, say which part of the rule it failed.

YOUR TASK: implement ``filter_with_log``.
"""

from __future__ import annotations

from typing import Literal, TypedDict

from shared.retrieval import AccessFilterOptions, ScoredId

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

    The *decision* comes from ``apply_access_filter`` alone: a candidate is
    in ``result["kept"]`` exactly when the shared filter kept it. The log
    only explains that decision; it never overrides it.
    """
    raise NotImplementedError("Implement filterWithLog")
