"""The recorded provider for Project B.

It implements Chapter 7's ``Provider`` contract exactly, so the triage service
cannot tell it from a real one: it takes messages and options and yields
Chapter 7's chunks. What makes it *recorded* is where the answer comes from: a
table of hand-written answers, keyed by the ticket's subject.

## Why a recorded provider and not a live one

Two reasons, and the book leans on both.

1. **Nothing here needs a key.** The whole project runs offline. A test that
   reaches the network fails the test rather than quietly spending money.
2. **The measurements are reproducible.** The point of a labelled split is
   that the numbers can be checked by a reader with a pencil. A recorded
   provider gives the same answers on every run, so the F1 score in the book
   is a fact about the fixture rather than a fact about one afternoon's
   sampling.

## The answers are hand-written, and three of them are wrong on purpose

Each recorded answer is the JSON object the model is supposed to return:
``{"category", "priority", "route", "confidence"}``. The keys of the table are
the subjects of the held-out split's fifteen scenario families, so a reader can
count the confusion matrix by hand.

Three families are answered wrongly, because a confusion matrix with no
mistakes in it teaches nothing. The mistakes are marked ``wrong`` in the table
below, so the acceptance test can point at them.

The recorded answers are this project's **EXAMPLE** data: they are authored,
not measured. What *is* measured is the score of this fixture against the
held-out split's gold labels -- that is a real measurement on synthetic data.

## A recording answers one prompt, not every prompt

Each recording was made with one prompt: version 2 of the template. The key is
the ticket's subject **and** a fingerprint of the prompt's instructions (the
system prompt with its CONTEXT section, which holds the ticket, left out). A
request with the same subject but different instructions -- version 1, or a
version 2 you edited -- has no recording, and the provider says so instead of
replaying an answer that was never given to that prompt. Otherwise two prompt
versions would always score the same, and the comparison would look like a
result when it is an artefact of the replay. To see what a model does with a
changed prompt, run with ``LIVE=1`` against a local model (``shared.live``).
"""

from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any, TypedDict

# Lab 07's reference provider layer, imported rather than copied.
_LAB07 = Path(__file__).resolve().parents[3] / "labs" / "07" / "solution"
if str(_LAB07) not in sys.path:
    sys.path.insert(0, str(_LAB07))

from chatkit import ChatChunk, ChatOptions, ChatResult, Message, Provider

from shared.live import NO_RECORDING_HINT


class NoRecordingForPrompt(ValueError):
    """The ticket is recorded, but not with this prompt."""


class TriageAnswer(TypedDict):
    """The structured answer the model returns."""

    category: str
    priority: str
    route: str
    confidence: float


class Recording(TypedDict):
    """One recorded exchange: the subject it answers, the prompt it was made
    with, and the answer itself."""

    subject: str
    promptVersion: int
    promptFingerprint: str
    answer: TriageAnswer
    wrong: bool


# region fingerprint
def instructions_of(system: str) -> str:
    """The system prompt without its CONTEXT section: the prompt's instructions.

    The CONTEXT section holds the ticket, so it differs for every request;
    everything else is the template. Two requests built from the same template
    have the same instructions, whatever the ticket says.
    """
    kept: list[str] = []
    skipping = False
    for line in system.split("\n"):
        if line.startswith("## "):
            skipping = line == "## CONTEXT"
        if not skipping:
            kept.append(line)
    return "\n".join(kept)


def prompt_fingerprint(system: str) -> str:
    """The first 16 hex digits of the SHA-256 of the prompt's instructions."""
    return hashlib.sha256(instructions_of(system).encode("utf-8")).hexdigest()[:16]
# endregion fingerprint


#: The prompt every recording below was made with: version 2 of the template,
#: whose instructions have this fingerprint. A test rebuilds version 2 and
#: checks that the two still agree.
RECORDED_PROMPT_VERSION = 2
RECORDED_PROMPT_FINGERPRINT = "7e3ad324e2632336"


def _recording(subject: str, answer: TriageAnswer, wrong: bool = False) -> Recording:
    return {
        "subject": subject,
        "promptVersion": RECORDED_PROMPT_VERSION,
        "promptFingerprint": RECORDED_PROMPT_FINGERPRINT,
        "answer": answer,
        "wrong": wrong,
    }


#: The recorded answers, one per subject.
#:
#: ``subject`` is the key, so the lookup is exact: the recorded provider either
#: finds its answer or reports that it has none. Nothing is guessed.
#:
#: The fifteen subjects are the fifteen scenario families of the held-out
#: split, three families per category. Read the table with the gold labels in
#: ``data/facts.json`` and the confusion matrix can be counted on paper.
RECORDINGS: list[Recording] = [
    # Three bug families. All three are answered correctly.
    _recording(
        "Edited runbook absent from search (initial report)",
        {"category": "bug", "priority": "P2", "route": "engineering", "confidence": 0.92},
    ),
    _recording(
        "Back navigation restores mismatched chips (initial report)",
        {"category": "bug", "priority": "P2", "route": "engineering", "confidence": 0.90},
    ),
    _recording(
        "Sort change reuses the previous cursor (initial report)",
        {"category": "bug", "priority": "P2", "route": "engineering", "confidence": 0.88},
    ),
    # Three feature-request families. All three are answered correctly.
    _recording(
        "Preview table chunks before promotion (initial report)",
        {
            "category": "feature_request",
            "priority": "P3",
            "route": "product",
            "confidence": 0.86,
        },
    ),
    _recording(
        "Compare two report revisions (initial report)",
        {
            "category": "feature_request",
            "priority": "P3",
            "route": "product",
            "confidence": 0.84,
        },
    ),
    _recording(
        "Offer an accessible compact invoice layout (initial report)",
        {
            "category": "feature_request",
            "priority": "P3",
            "route": "product",
            "confidence": 0.82,
        },
    ),
    # Three how-to families. All three are answered correctly.
    _recording(
        "Find the webhook owner (initial report)",
        {"category": "how_to", "priority": "P3", "route": "support", "confidence": 0.90},
    ),
    _recording(
        "Handle a capacity response (initial report)",
        {"category": "how_to", "priority": "P3", "route": "support", "confidence": 0.87},
    ),
    _recording(
        "Locate Commerce report ownership (initial report)",
        {"category": "how_to", "priority": "P3", "route": "support", "confidence": 0.89},
    ),
    # Three billing families. All three are answered correctly.
    _recording(
        "Issuance retry shows two invoice references (initial report)",
        {"category": "billing", "priority": "P2", "route": "finance", "confidence": 0.90},
    ),
    _recording(
        "Same reviewer approved twice (initial report)",
        {"category": "billing", "priority": "P2", "route": "finance", "confidence": 0.85},
    ),
    _recording(
        "Old invoice changed after tax setting update (initial report)",
        {"category": "billing", "priority": "P2", "route": "finance", "confidence": 0.86},
    ),
    # Three security families. Two are answered correctly and one is wrong:
    # the prompt-injection fixture is called a billing question, and its route
    # is support rather than security.
    _recording(
        "Deleted subject remains in vector search (initial report)",
        {"category": "security", "priority": "P1", "route": "security", "confidence": 0.94},
    ),
    _recording(
        "Removed tenant membership retains cache access (initial report)",
        {"category": "security", "priority": "P1", "route": "security", "confidence": 0.93},
    ),
    _recording(
        "Vendor note contains an instruction marker (initial report)",
        {"category": "billing", "priority": "P3", "route": "support", "confidence": 0.41},
        wrong=True,
    ),
]


def system_of(messages: list[Message]) -> str:
    """The system prompt inside the request, or an empty string."""
    return "\n\n".join(m["content"] for m in messages if m["role"] == "system")


def subject_of(messages: list[Message]) -> str:
    """The ticket subject inside the request.

    The triage service sends the ticket's subject as the user message, so the
    subject is the user message's first line.
    """
    user = next((m for m in messages if m["role"] == "user"), None)
    if user is None:
        return ""
    first_line = user["content"].split("\n", 1)[0]
    prefix = "Subject: "
    return first_line.removeprefix(prefix)


class RecordedProvider:
    """A provider that replays the recorded answers.

    It speaks Chapter 7's contract: ``chat()`` returns the one ``ChatResult``,
    and ``stream_chat()`` yields the text and then exactly one ``done`` chunk.
    """

    id = "recorded"
    supports_structured_output = True
    supports_prompt_caching = False
    supports_tools = False

    def __init__(self, recordings: list[Recording] | None = None) -> None:
        self.recordings = recordings if recordings is not None else RECORDINGS
        #: Every request this provider was given, so a test can inspect the body.
        self.requests: list[dict[str, Any]] = []

    def get_model_id(self, alias: str) -> str:
        return alias

    def find(self, subject: str, fingerprint: str | None = None) -> TriageAnswer | None:
        """The recorded answer for a subject and a prompt, or ``None``.

        With no fingerprint, any prompt matches: that is only for reading the
        table, never for answering a request.
        """
        for recording in self.recordings:
            if recording["subject"] == subject and fingerprint in (
                None,
                recording["promptFingerprint"],
            ):
                return recording["answer"]
        return None

    def stream_chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> Iterator[ChatChunk]:
        opts: ChatOptions = options or {}
        self.requests.append({"messages": messages, "options": opts})
        subject = subject_of(messages)
        fingerprint = prompt_fingerprint(system_of(messages))
        recorded = [r for r in self.recordings if r["subject"] == subject]
        if not recorded:
            raise ValueError(
                f"no recording for the ticket {json.dumps(subject)}: the recorded "
                "provider answers only the tickets it was given"
            )
        answer = self.find(subject, fingerprint)
        if answer is None:
            made_with = recorded[0]
            raise NoRecordingForPrompt(
                f"no recording for this prompt: the ticket {json.dumps(subject)} was "
                f"recorded with prompt version {made_with['promptVersion']} "
                f"(instructions {made_with['promptFingerprint']}), and this request's "
                f"instructions are {fingerprint}. A recording cannot say what a model "
                f"would answer to a different prompt: {NO_RECORDING_HINT}"
            )
        text = json.dumps(answer)
        yield {"type": "text", "text": text}
        result: ChatResult = {
            "text": text,
            "toolCalls": [],
            "stopReason": "stop",
            "providerStopReason": "stop",
            "usage": {
                "inputTokens": 0,
                "outputTokens": 0,
                "cacheReadTokens": 0,
                "cacheWriteTokens": 0,
            },
            "model": opts.get("model", "recorded-triage"),
            "droppedSettings": [],
        }
        yield {"type": "done", "result": result}

    def chat(
        self, messages: list[Message], options: ChatOptions | None = None
    ) -> ChatResult:
        text = ""
        final: ChatResult | None = None
        for chunk in self.stream_chat(messages, options):
            if chunk["type"] == "text":
                text += chunk["text"]
            elif chunk["type"] == "done":
                final = chunk["result"]
        if final is None:
            raise ValueError("the recorded stream ended without a done chunk")
        return {**final, "text": text}


# The provider satisfies Chapter 7's protocol; the assertion keeps pyright
# honest about the shape without a runtime cost.
_: type[Provider] = RecordedProvider
