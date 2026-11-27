"""EXAMPLE replies, normalised to the lab helper's shape: {text, reason}."""

import json
from typing import TypedDict


class Completion(TypedDict):
    text: str
    reason: str


def parses(text: str) -> bool:
    try:
        json.loads(text)
    except ValueError:
        return False
    return True


# region verdict
def verdict(reply: Completion) -> str:
    # Read the stop reason first: a cut-off reply can still parse.
    if reply["reason"] == "length":
        return "cut off: regenerate with more room"
    if reply["reason"] != "stop":
        return f"no answer: {reply['reason']}"
    return "use it" if parses(reply["text"]) else "not JSON: check the prompt"


# endregion verdict


replies: list[Completion] = [
    {"text": '{"answer":"Use a budget.","sources":["guide"]}', "reason": "stop"},
    {"text": '{"answer":"Use a bud', "reason": "length"},
    {"text": "196", "reason": "length"},
    {"text": "", "reason": "refusal"},
    {"text": "Sure! Here is the JSON:", "reason": "stop"},
]
print("reason   parses  verdict")
for reply in replies:
    parsed = "yes" if parses(reply["text"]) else "no"
    print(f"{reply['reason']:<9}{parsed:<8}{verdict(reply)}")
