"""Lab 33 Starter: Forget-This-User cascading deletion & privacy pipeline.

Complete the TODO sections to pass all checkpoints.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass


@dataclass
class PiiScanResult:
    sanitized: str
    pii_types: list[str]


@dataclass
class FairnessReport:
    ratio: float
    # Pairs in which the decision changed with the demographic marker.
    flipped_pairs: int
    fair: bool


@dataclass
class StoreReceipt:
    store: str
    purged_count: int
    receipt_id: str
    tombstone_id: str
    cascade_id: str
    verified: bool
    error: str | None = None


@dataclass
class DeletionAuditResult:
    receipts: list[StoreReceipt]
    verified: bool
    cascade_id: str


STORE_NAMES = (
    "POSTGRES",
    "MESSAGES",
    "VECTOR_INDEX",
    "TRACES",
    "EVAL_SETS",
    "FINE_TUNING",
    "MEMORY",
    "CACHE",
)


class ForgetThisUserPipeline:
    def __init__(
        self,
        data_dir: str | None = None,
        failing_stores: list[str] | None = None,
    ) -> None:
        # TODO: create one real on-disk store per name in STORE_NAMES.
        self.data_dir = data_dir

    def close(self) -> None:
        # TODO: release any resources you allocate.
        pass

    def seed_user(
        self,
        user_id: str,
        name: str,
        messages: list[str],
        chunk_ids: list[str],
        session_keys: list[str],
    ) -> None:
        # TODO: seed records into every real store, each with the user who owns it.
        pass

    def redact(self, text: str) -> PiiScanResult:
        # TODO: detect and redact API keys (sk-..., and GitHub's ghp_... and
        # github_pat_...), SSNs and emails.
        return PiiScanResult(sanitized="", pii_types=[])

    def audit_fairness(
        self,
        baseline_inputs: list[str],
        counterfactual_inputs: list[str],
        classifier: Callable[[str], bool],
    ) -> FairnessReport:
        # TODO: count the pairs whose decision changed and compute the four-fifths ratio.
        # The audit is fair only if no pair flipped and the ratio is at least 0.8.
        return FairnessReport(ratio=0.0, flipped_pairs=0, fair=False)

    def forget_user(self, user_id: str) -> DeletionAuditResult:
        # TODO: append a tombstone to each store before deleting, re-read to
        # verify, and return a receipt per store. Match the whole owner id:
        # "usr_1" is also a part of "usr_10".
        return DeletionAuditResult(receipts=[], verified=False, cascade_id="")
