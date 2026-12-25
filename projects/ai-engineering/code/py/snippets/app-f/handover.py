"""Appendix F interview drill: when to hand a conversation to a human.

The region below is the snippet shown in the book.
"""

# region handover
import re
from collections.abc import Sequence
from typing import Literal, TypedDict


class Turn(TypedDict):
    user_query: str
    confidence: float
    frustrated: bool


class Decision(TypedDict, total=False):
    escalate: bool
    reason: Literal["user_requested", "low_confidence", "frustration"]


# Match a request for a person. "agent" alone also appears in "user agent".
HUMAN_REQUEST = re.compile(
    r"\b(talk|speak|chat) (to|with) ((a|an|the) )?((real|live|human) )?"
    r"(human|person|agent|representative|operator|someone)\b"
    r"|\b(transfer|connect) me to ((a|an) )?((real|live|human) )?"
    r"(human|person|agent|representative|operator)\b"
    r"|\b(want|need) (a )?((real|live) )?(human|person|representative|operator)\b"
    r"|\b(real|live) (person|human)\b|\b(human|live) agent\b"
    r"|^\W*(human|agent|representative|operator)(,? please)?\W*$",
    re.IGNORECASE,
)


def handover(history: Sequence[Turn], current: Turn, threshold: float = 0.65) -> Decision:
    if HUMAN_REQUEST.search(current["user_query"]):
        return {"escalate": True, "reason": "user_requested"}
    if current["frustrated"]:
        return {"escalate": True, "reason": "frustration"}
    # The current turn counts too: otherwise the handover comes one turn late.
    recent = [*history, current][-2:]
    if len(recent) == 2 and all(t["confidence"] < threshold for t in recent):
        return {"escalate": True, "reason": "low_confidence"}
    return {"escalate": False}
# endregion handover
