"""The recorded triage service for Lab 10. Do not edit it: the starter and the
solution hold identical copies, so the lab always replays the same data.

The recordings live in ``assets/data/chapter10-tickets.js``, the same file the
chapter's confusion-matrix playground reads, so the page and the lab can never
disagree about the data. They are EXAMPLE data: written by hand for this book,
not captured from a live API.

Everything here is offline. There is no network call, no API key and no
provider: :func:`classify` replays a recording.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, TypedDict, cast

TICKET_FILE = (
    Path(__file__).resolve().parents[5] / "assets" / "data" / "chapter10-tickets.js"
)
PREFIX = "window.CH10_TICKETS = "


class Classification(TypedDict):
    """The structured answer the classifier returns."""

    label: str
    confidence: float
    reason: str


class Ticket(TypedDict):
    """One labelled ticket: the text, the label a person wrote and the model's reply."""

    id: str
    text: str
    label: str
    reply: Classification


class TicketFile(TypedDict):
    provenance: str
    positiveClass: str
    classes: list[str]
    tickets: list[Ticket]


def load_tickets() -> TicketFile:
    """Read the recordings. The file is a classic script; strip the assignment to get JSON."""
    source = TICKET_FILE.read_text(encoding="utf-8").strip()
    start = source.find(PREFIX)
    if start == -1 or not source.endswith(";"):
        raise ValueError("chapter10-tickets.js has an unexpected shape")
    return json.loads(source[start + len(PREFIX) : -1])  # type: ignore[no-any-return]


_TICKETS = load_tickets()

#: Every recorded ticket, in order.
TICKETS: list[Ticket] = _TICKETS["tickets"]

#: Where the recordings came from, so the lab can say it out loud.
PROVENANCE: str = _TICKETS["provenance"]

#: The label the playground's confusion matrix treats as positive.
POSITIVE_CLASS: str = _TICKETS["positiveClass"]

#: The labels this task can produce.
CLASSES: list[str] = _TICKETS["classes"]


def classify(ticket: str) -> Classification:
    """Classify one ticket, offline, from the recording.

    The ticket's text is looked up in the recordings. A ticket that is not in the
    recordings is an error, not a guess: the lab must never invent an answer.
    """
    for entry in TICKETS:
        if entry["text"] == ticket:
            reply = entry["reply"]
            return {
                "label": reply["label"],
                "confidence": float(reply["confidence"]),
                "reason": reply["reason"],
            }
    raise ValueError(f"no recording for that ticket: {ticket}")


def classify_all() -> list[tuple[Ticket, Classification]]:
    """Classify every recorded ticket, offline, in order."""
    return [(ticket, classify(ticket["text"])) for ticket in TICKETS]


def parse_structured_output(text: str) -> Classification:
    """Parse the text a structured-output API returns into its fields.

    A structured-output API returns one JSON object. This parser accepts exactly
    that: an object with a string ``label``, a number ``confidence`` and a string
    ``reason``. Anything else is an error, because a half-parsed answer is worse
    than a loud one.
    """
    try:
        loaded: Any = json.loads(text)
    except json.JSONDecodeError as error:
        raise ValueError(f"the reply is not JSON: {error}") from error
    if not isinstance(loaded, dict):
        raise TypeError("the reply is not a JSON object")
    parsed = cast("dict[str, Any]", loaded)
    label = parsed.get("label")
    if not isinstance(label, str):
        raise TypeError("the reply has no label")
    if not label:
        raise ValueError("the reply has no label")
    confidence = parsed.get("confidence")
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)):
        raise TypeError("the reply has no numeric confidence")
    reason = parsed.get("reason")
    if not isinstance(reason, str):
        raise TypeError("the reply has no reason")
    return {"label": label, "confidence": float(confidence), "reason": reason}
