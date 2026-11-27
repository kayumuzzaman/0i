"""Appendix F interview drill: when to hand a conversation to a human.

The region below is the snippet shown in the book.
"""

# region handover
from collections.abc import Sequence
from typing import Literal, TypedDict


class Turn(TypedDict):
    user_query: str
    confidence: float
    frustrated: bool


class Decision(TypedDict, total=False):
    escalate: bool
    reason: Literal["user_requested", "low_confidence", "frustration"]


HUMAN_WORDS: tuple[str, ...] = ("human", "agent", "representative", "operator")


def handover(history: Sequence[Turn], current: Turn, threshold: float = 0.65) -> Decision:
    if any(word in current["user_query"].lower() for word in HUMAN_WORDS):
        return {"escalate": True, "reason": "user_requested"}
    if current["frustrated"]:
        return {"escalate": True, "reason": "frustration"}
    recent = history[-2:]
    if len(recent) == 2 and all(t["confidence"] < threshold for t in recent):
        return {"escalate": True, "reason": "low_confidence"}
    return {"escalate": False}
# endregion handover
