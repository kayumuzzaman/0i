"""Lab 33 Solution: Forget-This-User cascading deletion over real local stores.

The stores are real files on disk under a per-run temporary directory, not
in-memory maps. A deletion writes a tombstone to every store *before* removing
records, then re-reads the store to verify the purge and returns a receipt per
store. There is no live Postgres, Redis or vector database here: those hosted
systems are the seam a deployment substitutes for FileStore; the
cascade/verification logic is the real thing.
"""

from __future__ import annotations

import json
import re
import tempfile
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any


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


@dataclass
class _Tombstone:
    user_id: str
    cascade_id: str
    tombstone_id: str
    record_count: int
    at_ms: int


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


class _FileStore:
    """A durable, append-tombstone-then-delete local store."""

    def __init__(self, name: str, root: Path, fail_on_write: bool = False) -> None:
        self.name = name
        self.dir = root / name.lower()
        self.dir.mkdir(parents=True, exist_ok=True)
        self._records = self.dir / "records.json"
        self._tombstones = self.dir / "tombstones.jsonl"
        self.armed = fail_on_write
        self.fail_on_write = False
        if not self._records.exists():
            self._records.write_text("[]", encoding="utf-8")
        if not self._tombstones.exists():
            self._tombstones.write_text("", encoding="utf-8")

    def write_records(self, rows: list[dict[str, str]]) -> None:
        if self.fail_on_write:
            raise OSError(f"store {self.name} write failed")
        scratch = self._records.with_suffix(".json.tmp")
        scratch.write_text(json.dumps(rows), encoding="utf-8")
        scratch.replace(self._records)

    def read_records(self) -> list[dict[str, str]]:
        loaded: Any = json.loads(self._records.read_text(encoding="utf-8"))
        return [dict(row) for row in loaded]

    def append_tombstone(self, tombstone: _Tombstone) -> None:
        if self.fail_on_write:
            raise OSError(f"store {self.name} write failed")
        line = json.dumps(tombstone.__dict__) + "\n"
        with self._tombstones.open("a", encoding="utf-8") as handle:
            handle.write(line)

    def has_tombstone(self, cascade_id: str, user_id: str) -> bool:
        for line in self._tombstones.read_text(encoding="utf-8").splitlines():
            if not line:
                continue
            parsed: dict[str, Any] = json.loads(line)
            if parsed.get("cascade_id") == cascade_id and parsed.get("user_id") == user_id:
                return True
        return False


class ForgetThisUserPipeline:
    def __init__(
        self,
        data_dir: str | None = None,
        failing_stores: list[str] | None = None,
    ) -> None:
        self.data_dir = Path(data_dir or tempfile.mkdtemp(prefix="forget-user-"))
        failing = set(failing_stores or [])
        self._stores: dict[str, _FileStore] = {
            name: _FileStore(name, self.data_dir, name in failing)
            for name in STORE_NAMES
        }

    def close(self) -> None:
        import shutil

        shutil.rmtree(self.data_dir, ignore_errors=True)

    def seed_user(
        self,
        user_id: str,
        name: str,
        messages: list[str],
        chunk_ids: list[str],
        session_keys: list[str],
    ) -> None:
        rows: dict[str, list[dict[str, str]]] = {
            "POSTGRES": [{"key": user_id, "value": name}],
            "MESSAGES": [
                {"key": f"{user_id}:msg:{i}", "value": m}
                for i, m in enumerate(messages)
            ],
            "VECTOR_INDEX": [{"key": c, "value": user_id} for c in chunk_ids],
            "TRACES": [
                {"key": f"{user_id}:trace:1", "value": "query trace"},
                {"key": f"{user_id}:trace:2", "value": "tool trace"},
            ],
            "EVAL_SETS": [{"key": f"{user_id}:eval:1", "value": "labelled case"}],
            "FINE_TUNING": [{"key": f"{user_id}:train:1", "value": "train example"}],
            "MEMORY": [{"key": f"{user_id}:memory:1", "value": "long term memory"}],
            "CACHE": [{"key": k, "value": "session"} for k in session_keys],
        }
        for store_name, store_rows in rows.items():
            store = self._stores[store_name]
            store.write_records([*store.read_records(), *store_rows])

    # Checkpoint 1: PII masking.
    def redact(self, text: str) -> PiiScanResult:
        sanitized = text
        pii_types: list[str] = []
        rules: list[tuple[str, re.Pattern[str], str]] = [
            (
                "API_KEY",
                re.compile(r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b"),
                "<REDACTED_API_KEY>",
            ),
            ("SSN", re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), "<REDACTED_SSN>"),
            (
                "EMAIL",
                re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
                "<REDACTED_EMAIL>",
            ),
        ]
        for pii_type, pattern, replacement in rules:
            if pattern.search(sanitized):
                pii_types.append(pii_type)
                sanitized = pattern.sub(replacement, sanitized)
        return PiiScanResult(sanitized=sanitized, pii_types=pii_types)

    # Checkpoint 2: counterfactual fairness: changed decisions, and the four-fifths rule.
    def audit_fairness(
        self,
        baseline_inputs: list[str],
        counterfactual_inputs: list[str],
        classifier: Callable[[str], bool],
    ) -> FairnessReport:
        if not baseline_inputs or len(baseline_inputs) != len(counterfactual_inputs):
            # Nothing was compared, and that is not a pass.
            raise ValueError("audit_fairness needs pairs of inputs")
        approved_a = [classifier(text) for text in baseline_inputs]
        approved_b = [classifier(text) for text in counterfactual_inputs]
        flipped_pairs = sum(1 for a, b in zip(approved_a, approved_b, strict=True) if a != b)
        rate_a = sum(approved_a) / len(approved_a)
        rate_b = sum(approved_b) / len(approved_b)
        min_rate, max_rate = min(rate_a, rate_b), max(rate_a, rate_b)
        ratio = min_rate / max_rate if max_rate > 0 else 1.0
        # No pair may flip. The ratio is a second, weaker measure: flips in opposite
        # directions cancel out in it.
        fair = flipped_pairs == 0 and ratio >= 0.8
        return FairnessReport(ratio=ratio, flipped_pairs=flipped_pairs, fair=fair)

    # Checkpoint 3: tombstone cascade with per-store receipts and verification.
    def forget_user(self, user_id: str) -> DeletionAuditResult:
        cascade_id = str(uuid.uuid4())
        receipts: list[StoreReceipt] = []

        for store_name in STORE_NAMES:
            store = self._stores[store_name]
            store.fail_on_write = store.armed
            tombstone_id = f"tomb_{store_name.lower()}_{cascade_id[:8]}"
            receipt_id = f"rcpt_{store_name.lower()}_{cascade_id[:8]}"
            try:
                before = store.read_records()

                def matches(
                    row: dict[str, str], store_name: str = store_name
                ) -> bool:
                    if store_name == "VECTOR_INDEX":
                        return row["value"] == user_id
                    return user_id in row["key"]

                purged_count = sum(1 for row in before if matches(row))

                # 1. Record intent durably before touching live data.
                store.append_tombstone(
                    _Tombstone(
                        user_id=user_id,
                        cascade_id=cascade_id,
                        tombstone_id=tombstone_id,
                        record_count=purged_count,
                        at_ms=int(time.time() * 1000),
                    )
                )

                # 2. Delete only the matching rows.
                store.write_records([row for row in before if not matches(row)])

                # 3. Verify from disk: no live row, tombstone present.
                after = store.read_records()
                verified = not any(matches(row) for row in after) and store.has_tombstone(
                    cascade_id, user_id
                )
                receipts.append(
                    StoreReceipt(
                        store=store_name,
                        purged_count=purged_count,
                        receipt_id=receipt_id,
                        tombstone_id=tombstone_id,
                        cascade_id=cascade_id,
                        verified=verified,
                    )
                )
            except OSError as exc:
                receipts.append(
                    StoreReceipt(
                        store=store_name,
                        purged_count=0,
                        receipt_id=receipt_id,
                        tombstone_id=tombstone_id,
                        cascade_id=cascade_id,
                        verified=False,
                        error=str(exc),
                    )
                )

        return DeletionAuditResult(
            receipts=receipts,
            verified=len(receipts) == len(STORE_NAMES)
            and all(receipt.verified for receipt in receipts),
            cascade_id=cascade_id,
        )
