"""Lab 11's fixture: a chat that remembers facts about you across sessions, and
forgets on request.

The replies are **EXAMPLE recordings**: authored to teach the memory lifecycle,
not captured from a model. There is no network call anywhere in this lab, and
the run needs no API key.

The TypeScript twin lives in ``code/ts/labs/11/chat.ts`` and the two produce
the same lines.
"""

from __future__ import annotations

from typing import Literal, TypedDict

#: Provenance line, printed first by the run.
PROVENANCE = (
    "EXAMPLE recording: authored replies, not model measurements; no network, no key"
)

#: The fixed date the recorded sessions use, so the ids and dates repeat.
FIXED_DATE = "2026-11-21"

#: The day the second session runs on: two days after the first.
SECOND_DATE = "2026-11-23"

MemoryKind = Literal["episodic", "semantic", "procedural"]


class Fact(TypedDict):
    """One thing the user tells the assistant."""

    #: The user's words, verbatim.
    text: str
    #: Which kind of memory it is.
    kind: str
    #: The reply the assistant gives, as recorded.
    reply: str


class Turn(TypedDict):
    """One turn of the chat: what the user says, and the query the store uses."""

    #: What the user says, verbatim.
    said: str
    #: The words the store searches for.
    query: str
    #: The reply the assistant gives, as recorded.
    reply: str


#: The facts the first session learns.
FIRST_SESSION: list[Fact] = [
    {
        "text": "My name is Sam and I work on the cache team at Kestrel.",
        "kind": "semantic",
        "reply": "Noted, Sam. The cache team at Kestrel.",
    },
    {
        "text": "I deploy on Friday afternoons, never on Monday.",
        "kind": "procedural",
        "reply": "Noted: Fridays, not Mondays.",
    },
    {
        "text": "Last week we shipped the cache fix that kept evicting hot keys.",
        "kind": "episodic",
        "reply": "Noted: the hot-key eviction fix shipped last week.",
    },
]

#: The questions the second session asks, and the replies as recorded.
SECOND_SESSION: list[Turn] = [
    {
        "said": "What do you remember about me?",
        "query": "",
        "reply": (
            "You are Sam, on the cache team at Kestrel. You deploy on Friday "
            "afternoons, and last week you shipped the cache fix for hot-key "
            "eviction."
        ),
    },
    {
        "said": "When do I deploy?",
        "query": "deploy",
        "reply": "You deploy on Friday afternoons, never on Monday.",
    },
]

#: The forget request, and the reply as recorded.
FORGET_REQUEST: Turn = {
    "said": "Forget what you know about my deployment day.",
    "query": "deploy",
    "reply": "Forgotten. I no longer have anything about your deployment day.",
}

#: The questions asked after the forget, and the replies as recorded.
AFTER_FORGET: list[Turn] = [
    {
        "said": "When do I deploy?",
        "query": "deploy",
        "reply": "I do not have anything about your deployment day.",
    },
    {
        "said": "What do you remember about me?",
        "query": "",
        "reply": (
            "You are Sam, on the cache team at Kestrel. You shipped the cache "
            "fix for hot-key eviction last week."
        ),
    },
]


class Source(TypedDict, total=False):
    """One thing the chat could put in the window."""

    id: str
    origin: str
    text: str
    priority: int
    required: bool
