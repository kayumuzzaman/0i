"""Step 1: turn the Kestrel tickets into fine-tuning records.

The tickets are the book's own: ``code/shared/kestrel/full/tickets.jsonl``,
2,000 synthetic tickets with gold labels (category, priority, route) and a
split. The split unit is the scenario family, so no family is in two splits.

Each ticket becomes one record in TRL's *conversational prompt-completion*
format::

    {"prompt": [{"role": "system", ...}, {"role": "user", ...}],
     "completion": [{"role": "assistant", "content": "{...labels as JSON...}"}]}

TRL's SFTTrainer applies the model's chat template to such a record and, by
default for this format, computes the loss on the completion only.

Three rules this module keeps, because each is a way to fool yourself:

- the gold labels reach the completion and never the prompt;
- exact duplicates are removed (every Kestrel ticket has a twin with the same
  text, a counterfactual cohort swap), so a ticket is not trained twice and an
  evaluation does not count it twice;
- a training record whose text also appears in a held-out split is refused.

Run it as ``python data.py OUT_DIR`` to write ``train.jsonl``,
``validation.jsonl`` and ``test.jsonl``. It needs only the standard library.
"""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

TICKETS = Path(__file__).resolve().parents[4] / "shared" / "kestrel" / "full" / "tickets.jsonl"
SPLITS = ("train", "validation", "test")
FIELDS = ("category", "priority", "route")

SYSTEM = (
    "You triage Kestrel support tickets. Reply with one JSON object with the "
    "keys category, priority and route, and nothing else."
)

Record = dict[str, list[dict[str, str]]]


def load_tickets(path: Path = TICKETS) -> list[dict[str, Any]]:
    """Every ticket in the file, in file order (the first line is a comment)."""
    rows: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            rows.append(json.loads(line))
    return rows


def text_key(ticket: Mapping[str, Any]) -> str:
    """Two tickets are the same example when this key is equal."""
    return re.sub(r"\s+", " ", f"{ticket['subject']}\n{ticket['body']}".strip().lower())


def prompt_messages(ticket: Mapping[str, Any]) -> list[dict[str, str]]:
    """What the model is shown: the subject and the body, nothing else."""
    return [
        {"role": "system", "content": SYSTEM},
        {"role": "user", "content": f"Subject: {ticket['subject']}\n\n{ticket['body']}"},
    ]


def answer(labels: Mapping[str, str]) -> str:
    """The target text: the labels as compact JSON, in a fixed key order."""
    return json.dumps({f: labels[f] for f in FIELDS}, separators=(",", ":"))


def to_record(ticket: Mapping[str, Any]) -> Record:
    return {
        "prompt": prompt_messages(ticket),
        "completion": [{"role": "assistant", "content": answer(ticket["labels"])}],
    }


def unique(tickets: Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """The first ticket of each text, in order."""
    seen: set[str] = set()
    out: list[Mapping[str, Any]] = []
    for t in tickets:
        k = text_key(t)
        if k not in seen:
            seen.add(k)
            out.append(t)
    return out


def prepare(tickets: Iterable[Mapping[str, Any]]) -> dict[str, list[Mapping[str, Any]]]:
    """The unique tickets of each split, with held-out text kept out of train."""
    rows = list(tickets)
    by_split = {s: unique(t for t in rows if t["split"] == s) for s in SPLITS}
    held_out = {text_key(t) for s in ("validation", "test") for t in by_split[s]}
    leaked = [t["id"] for t in by_split["train"] if text_key(t) in held_out]
    if leaked:
        raise ValueError(f"training tickets also in a held-out split: {', '.join(leaked[:5])}")
    return by_split


def write_jsonl(records: Iterable[Record], path: Path) -> int:
    lines = [json.dumps(r, ensure_ascii=False) for r in records]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return len(lines)


def main(out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    splits = prepare(load_tickets())
    for split, tickets in splits.items():
        n = write_jsonl((to_record(t) for t in tickets), out / f"{split}.jsonl")
        print(f"{split}: {n} records -> {out / f'{split}.jsonl'}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data")
