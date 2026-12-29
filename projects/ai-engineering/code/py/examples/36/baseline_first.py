"""Chapter 36: measure the non-AI baseline first, then decide whether AI is worth it.

Two parts.

1. A keyword baseline for Kestrel's ticket triage: five categories, four
   regular expressions and a default. The rules were written by reading the
   train split only, and are scored here on the held-out test split of the
   book's Kestrel fixture (code/shared/kestrel/full/tickets.jsonl, 300 test
   tickets, 60 per category). These numbers are measured by this code. The
   fixture is SYNTHETIC FICTION written for the book; its tickets are
   controlled variants of 100 authored families, not real customer tickets.

2. The decision. Three ways to triage 10,000 tickets a month: a person reads
   every ticket, the rules route them, or a model routes them. A wrong route
   costs a person 20 minutes to notice and fix. The model's accuracy is NOT
   measured here (no model is called): the table shows the cost at several
   assumed accuracies, so you can see the accuracy a model must reach on the
   same held-out tickets before it is worth building. All prices and minutes
   are EXAMPLE assumptions.

The TypeScript twin, baseline_first.ts, prints the same.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

TICKETS = Path(__file__).resolve().parents[3] / "shared" / "kestrel" / "full" / "tickets.jsonl"
CATEGORIES = ("bug", "feature_request", "how_to", "billing", "security")

# First match wins; anything unmatched is a bug report.
RULES = (
    ("security", r"\b(delet\w*|token|permission|access|membership|leak\w*|secret|credential|instruction marker|quarantin\w*|redact\w*|audit)\b"),
    ("billing", r"\b(invoice\w*|credit|tax|refund\w*|payment|charge\w*|ledger|approval)\b"),
    ("feature_request", r"\b(would like|we want|want to|could you add|offer|please add|request a|would help)\b"),
    ("how_to", r"\?|\b(how do|which service|where)\b"),
)
COMPILED = tuple((label, re.compile(pattern)) for label, pattern in RULES)


def load_split(split: str) -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for line in TICKETS.read_text(encoding="utf-8").splitlines():
        if line.startswith("{"):
            row = json.loads(line)
            if row["split"] == split:
                rows.append(row)
    return rows


def rule_label(ticket: dict[str, object]) -> str:
    text = f"{ticket['subject']} {ticket['body']}".lower()
    for label, pattern in COMPILED:
        if pattern.search(text):
            return label
    return "bug"


def main() -> None:
    print("=== Chapter 36: the baseline first (Kestrel triage, held-out test split) ===")
    test = load_split("test")
    gold = [str(t["labels"]["category"]) for t in test]  # type: ignore[index]
    pred = [rule_label(t) for t in test]
    correct = sum(g == p for g, p in zip(gold, pred))
    accuracy = correct / len(test)
    print(f"keyword baseline: {correct}/{len(test)} correct, accuracy {accuracy:.3f}")
    print(f"{'category':<16} {'precision':>9} {'recall':>7}")
    for c in CATEGORIES:
        tp = sum(g == c and p == c for g, p in zip(gold, pred))
        predicted = sum(p == c for p in pred)
        actual = sum(g == c for g in gold)
        precision = tp / predicted if predicted else 0.0
        print(f"{c:<16} {precision:>9.3f} {tp / actual:>7.3f}")
    # A perfect row on 60 tickets is a small sample: look at the larger split as well.
    train = [(str(t["labels"]["category"]), rule_label(t)) for t in load_split("train")]  # type: ignore[index]
    found = sum(g == p == "security" for g, p in train)
    actual = sum(g == "security" for g, _ in train)
    claimed = sum(p == "security" for _, p in train)
    print(
        f"security on the {len(train):,} train tickets: precision {found / claimed:.3f}, "
        f"recall {found / actual:.3f} ({actual - found} of {actual} missed)"
    )

    print("=== the decision: 10,000 tickets a month (EXAMPLE prices) ===")
    tickets = 10_000
    wage_per_min = 45 / 60
    manual = tickets * 3 * wage_per_min  # a person spends 3 minutes per ticket
    fix_cost = 20 * wage_per_min  # a wrong route costs 20 minutes later
    model_cost = 0.0065  # tokens per ticket, from Chapter 36's worked example
    print(f"a person triages every ticket: ${manual:,.0f} a month")
    rules = tickets * (1 - accuracy) * fix_cost
    print(f"the rules route every ticket: ${rules:,.0f} a month in wrong routes")
    for assumed in (0.80, 0.85, 0.90, 0.95):
        total = tickets * ((1 - assumed) * fix_cost + model_cost)
        verdict = "cheaper than people" if total < manual else "dearer than people"
        print(f"a model at an assumed {assumed:.2f} accuracy: ${total:,.0f} a month ({verdict})")
    break_even = 1 - (3 * wage_per_min - model_cost) / fix_cost
    print(f"break-even accuracy against people: {break_even:.4f}")


if __name__ == "__main__":
    main()
