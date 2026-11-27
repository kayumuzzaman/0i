"""Exercise 10.1's tests. The TypeScript twin is in ``code/ts/exercises/10.1/tests/``."""

from __future__ import annotations

import math

from bookrun.target import load

module = load("index")
buildPrompt = module.buildPrompt
instructionCost = module.instructionCost
READ_THE_DOCS_FIRST = module.READ_THE_DOCS_FIRST

PARTS = {
    "role": "You are the triage assistant for Kestrel, a ticketing system.",
    "task": "Read the ticket and return one label: bug, question or feature-request.",
    "context": (
        "A bug is something that used to work and no longer does. A question asks how to do "
        "something."
    ),
}


def test_leaves_the_prompt_alone_when_the_option_is_absent_or_false() -> None:
    plain = buildPrompt(PARTS)
    assert READ_THE_DOCS_FIRST not in plain["text"]
    assert plain["text"] == buildPrompt(PARTS, {"readTheDocsFirst": False})["text"]
    task = next(s for s in plain["sections"] if s["name"] == "TASK")
    assert task["text"] == PARTS["task"]


def test_adds_the_instruction_to_the_task_section_when_the_option_is_true() -> None:
    built = buildPrompt(PARTS, {"readTheDocsFirst": True})
    task = next(s for s in built["sections"] if s["name"] == "TASK")
    assert task["text"].endswith(READ_THE_DOCS_FIRST)
    assert task["text"].startswith(PARTS["task"])
    assert READ_THE_DOCS_FIRST in built["text"]


def test_keeps_the_shared_builders_section_order() -> None:
    built = buildPrompt(PARTS, {"readTheDocsFirst": True})
    assert [section["name"] for section in built["sections"]] == [
        "ROLE",
        "TASK",
        "CONTEXT",
    ]


def test_reports_the_tokens_and_the_cost_the_instruction_adds() -> None:
    without = buildPrompt(PARTS, {"pricePerMillionTokens": 3})
    with_ = buildPrompt(PARTS, {"pricePerMillionTokens": 3, "readTheDocsFirst": True})
    assert with_["tokens"] > without["tokens"]

    change = instructionCost(PARTS, 3)
    assert change["tokens"] == with_["tokens"]
    assert change["tokensAdded"] == with_["tokens"] - without["tokens"]
    assert change["tokensAdded"] > 0
    assert math.isclose(change["cost"], with_["estimatedCost"], rel_tol=1e-12)
    assert math.isclose(
        change["costAdded"], (change["tokensAdded"] / 1_000_000) * 3, rel_tol=1e-12
    )
    assert change["costAdded"] > 0


def test_prices_the_prompt_at_the_price_it_is_given() -> None:
    cheap = buildPrompt(PARTS, {"pricePerMillionTokens": 1})
    dear = buildPrompt(PARTS, {"pricePerMillionTokens": 10})
    assert math.isclose(dear["estimatedCost"], cheap["estimatedCost"] * 10, rel_tol=1e-12)
