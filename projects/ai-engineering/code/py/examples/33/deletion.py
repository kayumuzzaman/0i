"""Chapter 33: forget one user in every store, keep a retention schedule, and prove both.

Every store that can hold personal data is registered in a lineage registry with what
it holds and how long it may keep it. A write to an unregistered store is refused, so
the registry cannot fall behind the code. ``forget`` deletes, re-reads to verify, and
returns a receipt that names the person only by a keyed hash. The stores are in-memory
dicts standing in for Postgres, pgvector, Redis and the rest. Prints the same lines as
deletion.ts.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import sys
from dataclasses import asdict, dataclass, field
from datetime import date, timedelta


# region lineage
@dataclass(frozen=True)
class Row:
    id: str
    user_id: str
    created_at: str  # YYYY-MM-DD


@dataclass(frozen=True)
class StoreSpec:
    name: str
    holds: str
    retention_days: int | None  # None: kept until the account is closed
    deletable: (
        bool  # False: a copy you cannot delete yourself, such as a provider's logs
    )


@dataclass
class Store:
    spec: StoreSpec
    rows: dict[str, Row] = field(default_factory=dict[str, Row])


class LineageRegistry:
    def __init__(self) -> None:
        self.stores: dict[str, Store] = {}

    def register(self, spec: StoreSpec) -> None:
        self.stores[spec.name] = Store(spec)

    def write(self, store: str, row: Row) -> None:
        if store not in self.stores:
            raise KeyError(f"refused write to '{store}': not in the lineage registry")
        self.stores[store].rows[row.id] = row

    def count(self, store: str, user_id: str) -> int:
        return sum(1 for r in self.stores[store].rows.values() if r.user_id == user_id)


# endregion lineage


# region forget
@dataclass
class ReceiptLine:
    store: str
    removed: int
    remaining: int
    status: str


@dataclass
class Receipt:
    subject_ref: str
    requested_on: str
    lines: list[ReceiptLine]
    complete: bool


def subject_ref(key: str, user_id: str) -> str:
    """The receipt names the person by HMAC(key, user_id): findable by whoever holds the key, by nobody else."""
    return hmac.new(key.encode(), user_id.encode(), hashlib.sha256).hexdigest()[:16]


def forget(reg: LineageRegistry, user_id: str, key: str, today: str) -> Receipt:
    lines: list[ReceiptLine] = []
    for store in reg.stores.values():
        spec = store.spec
        mine = [r for r in store.rows.values() if r.user_id == user_id]
        if not spec.deletable:
            newest = max((r.created_at for r in mine), default=None)
            until = (
                (
                    date.fromisoformat(newest) + timedelta(days=spec.retention_days)
                ).isoformat()
                if newest and spec.retention_days is not None
                else "-"
            )
            status = f"expires by {until}" if mine else "nothing held"
            lines.append(ReceiptLine(spec.name, 0, len(mine), status))
            continue
        for r in mine:
            del store.rows[r.id]
        remaining = reg.count(
            spec.name, user_id
        )  # re-read: a delete is not done until a read says so
        lines.append(
            ReceiptLine(
                spec.name,
                len(mine),
                remaining,
                "verified" if remaining == 0 else "FAILED",
            )
        )
    complete = all(line.status in ("verified", "nothing held") for line in lines)
    return Receipt(subject_ref(key, user_id), today, lines, complete)


# endregion forget


# region retention
def sweep(reg: LineageRegistry, today: str) -> dict[str, int]:
    """Deletes every row older than its store's retention period; returns how many went from each store."""
    removed: dict[str, int] = {}
    now = date.fromisoformat(today)
    for store in reg.stores.values():
        n = 0
        spec = store.spec
        # A provider deletes by its own rule on the same schedule; there we drop only our record of it.
        if spec.retention_days is not None:
            for r in list(store.rows.values()):
                if (now - date.fromisoformat(r.created_at)).days > spec.retention_days:
                    del store.rows[r.id]
                    n += 1
        removed[spec.name] = n
    return removed


# endregion retention

STORES = [
    StoreSpec("postgres.users", "profile", None, True),
    StoreSpec("postgres.messages", "chat history", 365, True),
    StoreSpec("pgvector.chunks", "embedded tickets", 365, True),
    StoreSpec("redis.sessions", "recent turns", 1, True),
    StoreSpec("otel.traces", "redacted spans", 30, True),
    StoreSpec("evals.golden", "test cases", 180, True),
    StoreSpec("provider.logs", "prompts at the API", 30, False),
]


def seed() -> LineageRegistry:
    reg = LineageRegistry()
    for s in STORES:
        reg.register(s)
    rows = [
        ("postgres.users", "u1", "u-77192", "2025-03-02"),
        ("postgres.users", "u2", "u-10001", "2024-11-20"),
        ("postgres.messages", "m1", "u-77192", "2025-10-01"),
        ("postgres.messages", "m2", "u-77192", "2026-12-20"),
        ("postgres.messages", "m3", "u-10001", "2026-12-21"),
        ("pgvector.chunks", "c1", "u-77192", "2025-10-01"),
        ("pgvector.chunks", "c2", "u-77192", "2026-12-20"),
        ("pgvector.chunks", "c3", "u-77192", "2026-12-20"),
        ("redis.sessions", "s1", "u-77192", "2026-12-27"),
        ("redis.sessions", "s2", "u-10001", "2026-12-24"),
        ("otel.traces", "t1", "u-77192", "2026-12-20"),
        ("otel.traces", "t2", "u-10001", "2026-10-02"),
        ("evals.golden", "e1", "u-77192", "2026-08-14"),
        ("provider.logs", "p1", "u-77192", "2026-12-20"),
    ]
    for store, row_id, user_id, created_at in rows:
        reg.write(store, Row(row_id, user_id, created_at))
    return reg


def lineage_demo() -> list[str]:
    reg = seed()
    out: list[str] = []
    for s in STORES:
        keep = (
            "until closed"
            if s.retention_days is None
            else f"{s.retention_days} day{'' if s.retention_days == 1 else 's'}"
        )
        out.append(
            f"{s.name:<18} {s.holds:<19} keep {keep}{'' if s.deletable else ', not ours to delete'}"
        )
    try:
        reg.write("debug.dump", Row("d1", "u-77192", "2026-12-27"))
    except KeyError as e:
        out.append(str(e.args[0]))
    return out


def forget_demo() -> list[str]:
    reg = seed()
    receipt = forget(reg, "u-77192", "kestrel-receipt-key", "2026-12-27")
    out = [f"subject {receipt.subject_ref}, requested {receipt.requested_on}"]
    for line in receipt.lines:
        out.append(
            f"  {line.store:<18} removed {line.removed}, remaining {line.remaining}: {line.status}"
        )
    raw = "u-77192" in json.dumps(asdict(receipt))
    out.append(
        f"complete: {str(receipt.complete).lower()}; raw user id in receipt: {str(raw).lower()}"
    )
    others = sum(reg.count(s, "u-10001") for s in reg.stores)
    out.append(f"other user untouched: {others} rows")
    return out


def retention_demo() -> list[str]:
    removed = sweep(seed(), "2026-12-27")
    return [f"{store:<18} expired rows removed: {n}" for store, n in removed.items()]


SECTIONS = {
    "lineage": ("The lineage registry", lineage_demo),
    "forget": ("Forget u-77192 everywhere, then read back", forget_demo),
    "retention": ("Retention sweep on 2026-12-27", retention_demo),
}


if __name__ == "__main__":
    wanted = sys.argv[1:2] or list(SECTIONS)
    for i, key in enumerate(wanted):
        title, demo = SECTIONS[key]
        print(f"{chr(10) if i else ''}== {title} ==")
        for line in demo():
            print(line)
