"""Exercise 27.3: build a response-distillation set you would trust.

A teacher model labelled some Kestrel tickets. Its replies become the
student's training targets, so each one has to pass five checks, in this
order, and the first that fails is the reason it is dropped:

1. ``"held-out"``: the ticket is not in the ``train`` split. A validation or
   test ticket in the training set makes every later score meaningless.
2. ``"format"``: the reply is not a bare JSON object (a code fence or a
   sentence around it counts as not bare). The student copies whatever it is
   shown, fences included.
3. ``"labels"``: the keys are not exactly category, priority and route, or a
   value is not one of the allowed ones.
4. ``"disagrees"``: the ticket has gold labels and the reply's labels differ.
5. ``"duplicate"``: a ticket with the same text (after trimming, lower-casing
   and collapsing whitespace in ``subject + "\\n" + body``) was already kept.

A kept reply becomes one record in TRL's conversational prompt-completion
format. The reply text is kept exactly as the teacher wrote it.
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from typing import Any, TypedDict, cast

SYSTEM = (
    "You triage Kestrel support tickets. Reply with one JSON object with the "
    "keys category, priority and route, and nothing else."
)
ALLOWED = {
    "category": {"bug", "feature_request", "how_to", "billing", "security"},
    "priority": {"P1", "P2", "P3"},
    "route": {"engineering", "product", "support", "finance", "security"},
}


class Dropped(TypedDict):
    id: str
    reason: str


class DistillationSet(TypedDict):
    kept: list[dict[str, list[dict[str, str]]]]
    dropped: list[Dropped]


def user_message(ticket: Mapping[str, Any]) -> str:
    return f"Subject: {ticket['subject']}\n\n{ticket['body']}"


def parse_reply(text: str) -> tuple[dict[str, str] | None, str]:
    """The labels in a reply, or None and the reason ("format" or "labels")."""
    # TODO: this accepts anything json.loads can read somewhere in the text.
    start, end = text.find("{"), text.rfind("}")
    try:
        parsed: Any = json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return None, "format"
    value = cast(dict[str, Any], parsed)
    return {k: str(v) for k, v in value.items()}, ""


def build_distillation_set(
    tickets: Sequence[Mapping[str, Any]], replies: Sequence[Mapping[str, str]]
) -> DistillationSet:
    # TODO: drop held-out tickets, replies that disagree with gold labels and
    # duplicates, and record each dropped reply with its reason.
    by_id = {t["id"]: t for t in tickets}
    kept: list[dict[str, list[dict[str, str]]]] = []
    dropped: list[Dropped] = []
    for reply in replies:
        ticket = by_id[reply["ticketId"]]
        labels, reason = parse_reply(reply["text"])
        if labels is None:
            dropped.append({"id": ticket["id"], "reason": reason})
            continue
        kept.append({
            "prompt": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": user_message(ticket)},
            ],
            "completion": [{"role": "assistant", "content": reply["text"]}],
        })
    return {"kept": kept, "dropped": dropped}
