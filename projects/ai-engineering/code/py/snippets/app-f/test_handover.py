"""Offline test for the Appendix F handover drill (no model, no key)."""

import runpy
from pathlib import Path
from typing import TypedDict


class Turn(TypedDict):
    user_query: str
    confidence: float
    frustrated: bool


handover = runpy.run_path(str(Path(__file__).with_name("handover.py")))["handover"]


def turn(user_query: str, confidence: float, frustrated: bool = False) -> Turn:
    return {"user_query": user_query, "confidence": confidence, "frustrated": frustrated}


def test_asks_for_a_human():
    assert handover([], turn("Let me talk to a human please", 0.9)) == {
        "escalate": True,
        "reason": "user_requested",
    }


def test_frustration_precedes_confidence():
    assert handover([], turn("This is wrong", 0.9, True)) == {
        "escalate": True,
        "reason": "frustration",
    }


def test_two_low_confidence_turns_in_a_row_the_current_one_included():
    assert handover([turn("maybe", 0.4)], turn("not sure", 0.5)) == {
        "escalate": True,
        "reason": "low_confidence",
    }
    # A sure answer now ends the row.
    history: list[Turn] = [turn("maybe", 0.4), turn("not sure", 0.5)]
    assert handover(history, turn("thanks", 0.9)) == {"escalate": False}
    # One low turn is not two.
    assert handover([], turn("maybe", 0.4)) == {"escalate": False}


def test_stays_with_the_agent_otherwise():
    assert handover([turn("old", 0.1)], turn("hello", 0.9)) == {"escalate": False}

def test_matches_requests_not_words_that_contain_agent():
    for query in ["Can I talk to a person?", "I want to speak to an agent", "Please transfer me to a representative", "I need a real human", "agent, please", "Let me talk to someone"]:
        assert handover([], turn(query, 0.9)).get("reason") == "user_requested", query
    for query in ["The agent crashed again", "Our user agent string is wrong", "Is this agentic workflow safe?", "The operator pattern restarts the pod", "How many people attend in person?", "Humanize the error message"]:
        assert handover([], turn(query, 0.9)) == {"escalate": False}, query
