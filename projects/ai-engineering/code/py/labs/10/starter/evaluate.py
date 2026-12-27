"""The lab's own glue: build the triage prompt, replay the recorded tickets,
score the answers and print a report.

This file is the same in the starter and the solution: the difference is in
``prompt.py`` and ``metrics.py``, which the starter leaves for you to fill in
and the solution fills in from the shared layer.
"""

from __future__ import annotations

from typing import Any

from metrics import accuracy, confusionMatrix, f1, precision, recall
from prompt import PromptRegistry, buildPrompt
from triage import (
    CLASSES,
    POSITIVE_CLASS,
    PROVENANCE,
    TICKETS,
    Classification,
    classify,
    parse_structured_output,
)

from shared.live import live_provider

#: The price the lab uses to price a prompt: $2.00 per million input tokens.
PRICE_PER_MILLION_TOKENS = 2.0

#: The prompt the lab builds. The parts are the book's worked example.
TRIAGE_PROMPT: dict[str, Any] = {
    "role": "You are the triage assistant for Kestrel, a ticketing system.",
    "task": "Read the ticket and return one label: bug, question or feature-request.",
    "context": (
        "A bug is something that used to work and no longer does. A question asks how to do "
        "something. A feature request asks for behaviour that does not exist yet."
    ),
    "examples": [
        {
            "input": "The export button crashes when I pick a date range.",
            "output": "bug",
            "note": "a crash on a working action",
        },
        {
            "input": "How do I add a teammate?",
            "output": "question",
            "note": "asks how, nothing broken",
        },
    ],
    "constraints": [
        "Return one label and nothing else.",
        "Return JSON with the keys label, confidence and reason.",
        "If the ticket is ambiguous, pick the label for what the sender is asking for.",
    ],
    "outputFormat": (
        '{"label": "bug" | "question" | "feature-request", "confidence": 0.0, '
        '"reason": "one sentence"}'
    ),
}


#: The JSON schema a live model is asked to answer with.
CLASSIFICATION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["label", "confidence", "reason"],
    "properties": {
        "label": {"type": "string", "enum": ["bug", "question", "feature-request"]},
        "confidence": {"type": "number"},
        "reason": {"type": "string"},
    },
}


def classify_ticket(text: str) -> Classification:
    """Offline: the recorded reply. With ``LIVE=1``: the triage prompt, sent to a
    local model, and its reply parsed by the same strict parser. A reply the
    parser refuses stops the run with the parser's message: that is the model
    misbehaving, and the message says how.
    """
    live = live_provider()
    if live is None:
        return classify(text)
    built = buildPrompt(TRIAGE_PROMPT)
    reply = live.chat(
        [{"role": "system", "content": built["text"]}, {"role": "user", "content": text}],
        {"structuredOutput": {"name": "classification", "schema": CLASSIFICATION_SCHEMA}},
    )
    return parse_structured_output(reply["text"])


def score_pairs() -> list[dict[str, str]]:
    """The pairs the classifier produced, one per recorded ticket."""
    return [
        {"predicted": classify_ticket(ticket["text"])["label"], "actual": ticket["label"]}
        for ticket in TICKETS
    ]


def report() -> dict[str, Any]:
    """Score the recorded tickets and report the numbers the chapter quotes."""
    pairs = score_pairs()
    return {
        "total": len(pairs),
        "accuracy": accuracy(pairs),
        "precision": precision(pairs, POSITIVE_CLASS),
        "recall": recall(pairs, POSITIVE_CLASS),
        "f1": f1(pairs, POSITIVE_CLASS),
        "matrix": confusionMatrix(pairs, CLASSES),
    }


def build_registry() -> PromptRegistry:
    """Register the triage prompt twice: once as version 1 and once as version 2,
    with one extra constraint. The registry keeps both, so a ticket can be
    re-triaged with the older prompt and the difference measured.
    """
    registry = PromptRegistry()
    registry.register("triage", TRIAGE_PROMPT)
    registry.register(
        "triage",
        {
            **TRIAGE_PROMPT,
            "constraints": [
                *(TRIAGE_PROMPT["constraints"]),
                "Never answer with a label that is not in the list.",
            ],
        },
    )
    return registry


def run_lab() -> dict[str, Any]:
    """The whole lab, in one object, so the command line can print it."""
    built = buildPrompt(
        TRIAGE_PROMPT, {"pricePerMillionTokens": PRICE_PER_MILLION_TOKENS}
    )
    registry = build_registry()
    return {
        "prompt": built,
        "report": report(),
        "versions": [
            {"id": v["id"], "version": v["version"], "hash": v["hash"]}
            for v in registry.list("triage")
        ],
    }


#: Where the recordings came from.
RECORDINGS = PROVENANCE
