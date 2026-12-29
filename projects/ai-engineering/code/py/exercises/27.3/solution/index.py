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
import re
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
    if not (text.startswith("{") and text.endswith("}")):
        return None, "format"
    try:
        parsed: Any = json.loads(text)
    except json.JSONDecodeError:
        return None, "format"
    if not isinstance(parsed, dict):
        return None, "format"
    value = cast(dict[str, Any], parsed)
    if set(value) != set(ALLOWED) or any(value[k] not in ALLOWED[k] for k in ALLOWED):
        return None, "labels"
    return {k: str(value[k]) for k in ALLOWED}, ""


def _key(ticket: Mapping[str, Any]) -> str:
    return re.sub(r"\s+", " ", f"{ticket['subject']}\n{ticket['body']}".strip().lower())


def build_distillation_set(
    tickets: Sequence[Mapping[str, Any]], replies: Sequence[Mapping[str, str]]
) -> DistillationSet:
    by_id = {t["id"]: t for t in tickets}
    kept: list[dict[str, list[dict[str, str]]]] = []
    dropped: list[Dropped] = []
    seen: set[str] = set()
    for reply in replies:
        ticket = by_id[reply["ticketId"]]
        labels, reason = parse_reply(reply["text"])
        if ticket["split"] != "train":
            reason = "held-out"
        elif labels is not None and ticket.get("labels") and labels != ticket["labels"]:
            reason = "disagrees"
        elif labels is not None and _key(ticket) in seen:
            reason = "duplicate"
        if reason:
            dropped.append({"id": ticket["id"], "reason": reason})
            continue
        seen.add(_key(ticket))
        kept.append({
            "prompt": [
                {"role": "system", "content": SYSTEM},
                {"role": "user", "content": user_message(ticket)},
            ],
            "completion": [{"role": "assistant", "content": reply["text"]}],
        })
    return {"kept": kept, "dropped": dropped}
