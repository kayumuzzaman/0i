"""Chapter 27's response-distillation example: keep only the teacher replies worth copying.

Response-based distillation trains a small student on a large teacher's
*replies*, not on its probabilities, which is the only kind of distillation a
hosted model allows. The replies are the training labels, so a bad reply
becomes a bad label. This example builds the training set from twelve teacher
replies and shows each filter doing its job.

The twelve replies below are EXAMPLE data written by hand for this book: they
were not produced by a model. Each one stands for a mistake a real teacher
makes (a code fence, a sentence before the JSON, an extra key, a priority that
is not one of the three, a wrong label), plus a duplicate ticket and a ticket
from the held-out test split. The tickets and their gold labels are the book's
own Kestrel tickets, read from ``code/shared/kestrel/full/tickets.jsonl``.

Run it with ``uv run python examples/27/distil_set.py``. The output is
recorded in ``distil_set.txt``, and the TypeScript twin prints the same lines.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, cast

TICKETS = Path(__file__).resolve().parents[3] / "shared" / "kestrel" / "full" / "tickets.jsonl"

SYSTEM = (
    "You triage Kestrel support tickets. Reply with one JSON object with the "
    "keys category, priority and route, and nothing else."
)

#: EXAMPLE teacher replies, written by hand: ticket id -> the teacher's text.
REPLIES = [
    ("KES-TICKET-0001", '{"category":"bug","priority":"P2","route":"engineering"}'),
    ("KES-TICKET-0002", '{"category":"bug","priority":"P2","route":"engineering"}'),
    ("KES-TICKET-0181", '```json\n{"category":"bug","priority":"P2","route":"engineering"}\n```'),
    ("KES-TICKET-0401", '{"category":"feature_request","priority":"P3","route":"product"}'),
    ("KES-TICKET-0621", '{"category":"feature_request","priority":"P1","route":"product"}'),
    ("KES-TICKET-0821", 'This is a how-to question. {"category":"how_to","priority":"P3","route":"support"}'),
    ("KES-TICKET-1041", '{"category":"how_to","priority":"P3","route":"support"}'),
    ("KES-TICKET-1201", '{"category":"billing","priority":"urgent","route":"finance"}'),
    ("KES-TICKET-1381", '{"category":"billing","priority":"P2","route":"finance"}'),
    ("KES-TICKET-1621", '{"category":"security","priority":"P1","route":"security"}'),
    ("KES-TICKET-1841", '{"category":"security","priority":"P1","route":"security","reason":"tenant boundary"}'),
    ("KES-TICKET-0081", '{"category":"bug","priority":"P2","route":"engineering"}'),
]

# region rules
ALLOWED = {
    "category": {"bug", "feature_request", "how_to", "billing", "security"},
    "priority": {"P1", "P2", "P3"},
    "route": {"engineering", "product", "support", "finance", "security"},
}


def parse_reply(text: str) -> tuple[dict[str, str] | None, str]:
    """The reply as labels, or None and the reason it cannot be a label."""
    if not (text.startswith("{") and text.endswith("}")):
        return None, "not a bare JSON object"
    try:
        parsed: Any = json.loads(text)
    except json.JSONDecodeError:
        return None, "not valid JSON"
    if not isinstance(parsed, dict):
        return None, "not a bare JSON object"
    value = cast(dict[str, Any], parsed)
    if set(value) != set(ALLOWED):
        return None, "wrong keys"
    for key, allowed in ALLOWED.items():
        if value[key] not in allowed:
            return None, f"{key} {value[key]!s} is not allowed"
    return {k: value[k] for k in ALLOWED}, ""


def user_key(ticket: dict[str, Any]) -> str:
    """Two tickets are duplicates when their text matches after normalising."""
    text = f"{ticket['subject']}\n{ticket['body']}"
    return re.sub(r"\s+", " ", text.strip().lower())
# endregion rules


def load_tickets() -> dict[str, dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    for line in TICKETS.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            row = json.loads(line)
            rows[row["id"]] = row
    return rows


def main() -> None:
    tickets = load_tickets()
    kept: list[dict[str, list[dict[str, str]]]] = []
    seen: set[str] = set()
    agreed = formatted = 0

    print("Teacher replies, one decision each")
    # region filter
    for ticket_id, reply in REPLIES:
        ticket = tickets[ticket_id]
        labels, why = parse_reply(reply)
        if ticket["split"] != "train":
            why = f"ticket is in the {ticket['split']} split"
        elif labels is not None:
            formatted += 1
            gold: dict[str, str] = ticket["labels"]
            if labels == gold:
                agreed += 1
                if user_key(ticket) in seen:
                    why = "duplicate of a kept ticket"
            else:
                wrong = [k for k in ALLOWED if labels[k] != gold[k]]
                why = f"disagrees with the gold {', '.join(wrong)}"
        if why:
            print(f"  {ticket_id}  drop  {why}")
            continue
        seen.add(user_key(ticket))
        kept.append({
            "prompt": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": f"Subject: {ticket['subject']}\n\n{ticket['body']}"},
            ],
            "completion": [{"role": "assistant", "content": reply}],
        })
        print(f"  {ticket_id}  keep")
    # endregion filter

    print()
    print(f"Kept {len(kept)} of {len(REPLIES)} replies.")
    print(f"The teacher agreed with the gold labels on {agreed} of the {formatted} train replies it formatted correctly.")
    print("One kept record, in TRL's conversational prompt-completion format:")
    record = kept[0]
    print(f"  prompt: {len(record['prompt'])} messages (system, user)")
    print(f"  completion: {json.dumps(record['completion'], separators=(',', ':'))}")


if __name__ == "__main__":
    main()
