"""Step 4: score a model's replies on the held-out tickets, before and after.

A prediction file is JSONL, one ``{"id": ..., "text": ...}`` per ticket: the
raw text the model wrote. ``predict.py`` writes such files for the base model,
for the model with the adapter, and for the merged model under Ollama.

The scoring is strict, because the product is strict: a reply that is not one
bare JSON object with the three allowed keys and values is *invalid*, and an
invalid reply is wrong on every field. Category and route are scored with the
book's shared measurement layer (``shared.metrics.confusionMatrix``), with
macro-F1 over the real classes, so that a model that never says "billing"
cannot hide behind the other four. The share of invalid replies is reported
on its own line, because a fine-tune that fixes the format and a fine-tune
that fixes the judgement are different results.

``baseline`` answers with the most frequent training label for every field,
for every ticket. It needs no model, so it runs here, and it is the floor a
fine-tuned model has to clear.

Run it as ``python evaluate.py before.jsonl after.jsonl ...``: it rebuilds the
test split from the ticket file itself, so it needs no data folder.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any, TypedDict, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))  # code/py, for shared.metrics

from shared.metrics import confusionMatrix

FIELDS = ("category", "priority", "route")
ALLOWED: dict[str, tuple[str, ...]] = {
    "category": ("billing", "bug", "feature_request", "how_to", "security"),
    "priority": ("P1", "P2", "P3"),
    "route": ("engineering", "finance", "product", "security", "support"),
}
INVALID = "<invalid>"


class Score(TypedDict):
    n: int
    invalid: float
    exact: float
    accuracy: dict[str, float]
    macroF1: dict[str, float]


def parse_prediction(text: str) -> dict[str, str] | None:
    """The labels in a reply, or None if it is not one bare, valid JSON object."""
    text = text.strip()
    if not (text.startswith("{") and text.endswith("}")):
        return None
    try:
        parsed: Any = json.loads(text)
    except json.JSONDecodeError:
        return None
    if not isinstance(parsed, dict):
        return None
    value = cast(dict[str, Any], parsed)
    if set(value) != set(FIELDS):
        return None
    if any(value[f] not in ALLOWED[f] for f in FIELDS):
        return None
    return {f: str(value[f]) for f in FIELDS}


def score(predictions: Mapping[str, str], gold: Mapping[str, Mapping[str, str]]) -> Score:
    """Score raw replies (ticket id -> text) against gold labels (ticket id -> labels).

    Every gold ticket must have a prediction: a missing one is a bug in the run,
    not a wrong answer, so it raises.
    """
    missing = [tid for tid in gold if tid not in predictions]
    if missing:
        raise KeyError(f"no prediction for {len(missing)} tickets, e.g. {missing[0]}")
    parsed = {tid: parse_prediction(predictions[tid]) for tid in gold}
    n = len(gold)
    invalid = sum(1 for p in parsed.values() if p is None)
    exact = sum(1 for tid, p in parsed.items() if p is not None and all(p[f] == gold[tid][f] for f in FIELDS))
    accuracy: dict[str, float] = {}
    macro: dict[str, float] = {}
    for f in FIELDS:
        pairs = [
            {"predicted": INVALID if p is None else p[f], "actual": gold[tid][f]}
            for tid, p in parsed.items()
        ]
        # The invalid column is in the grid, so an invalid reply counts against
        # the true class's recall; the macro average is over the real classes.
        matrix = confusionMatrix(pairs, [*ALLOWED[f], INVALID])
        accuracy[f] = matrix["accuracy"]
        real = [row["f1"] for row in matrix["perClass"] if row["class"] != INVALID]
        macro[f] = sum(real) / len(real)
    return {
        "n": n,
        "invalid": invalid / n if n else 0.0,
        "exact": exact / n if n else 0.0,
        "accuracy": accuracy,
        "macroF1": macro,
    }


def baseline(train: Sequence[Mapping[str, Any]], held_out: Sequence[Mapping[str, Any]]) -> dict[str, str]:
    """The most frequent training label of each field, as a reply for every held-out ticket."""
    reply: dict[str, str] = {}
    for f in FIELDS:
        counts = Counter(str(t["labels"][f]) for t in train)
        # Ties go to the alphabetically first label, so the baseline is the same every run.
        reply[f] = min(counts, key=lambda label: (-counts[label], label))
    text = json.dumps(reply, separators=(",", ":"))
    return {str(t["id"]): text for t in held_out}


def format_scores(rows: Sequence[tuple[str, Score]]) -> str:
    lines = [f"{'':<22} {'n':>4} {'invalid':>8} {'exact':>6} {'cat acc':>8} {'cat F1':>7} {'pri acc':>8} {'route F1':>9}"]
    for name, s in rows:
        lines.append(
            f"{name:<22} {s['n']:>4} {s['invalid']:>8.3f} {s['exact']:>6.3f} "
            f"{s['accuracy']['category']:>8.3f} {s['macroF1']['category']:>7.3f} "
            f"{s['accuracy']['priority']:>8.3f} {s['macroF1']['route']:>9.3f}"
        )
    return "\n".join(lines)


def read_predictions(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            row = json.loads(line)
            out[str(row["id"])] = str(row["text"])
    return out


def main(argv: Sequence[str]) -> None:
    from data import load_tickets, prepare  # the sibling module

    splits = prepare(load_tickets())
    test = splits["test"]
    gold = {str(t["id"]): dict(t["labels"]) for t in test}
    rows: list[tuple[str, Score]] = [("majority baseline", score(baseline(splits["train"], test), gold))]
    for path in argv:
        rows.append((Path(path).stem, score(read_predictions(Path(path)), gold)))
    print(format_scores(rows))


if __name__ == "__main__":
    main(sys.argv[1:])
