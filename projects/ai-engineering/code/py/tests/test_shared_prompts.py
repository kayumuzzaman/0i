"""The shared prompt layer's own tests.

``code/ts/shared/prompts/`` holds the TypeScript twin of this suite, and the two
assert the same numbers, so a reader who moves between the TypeScript and the
Python side of the book sees one token count, not two.

The parity fixture lives at ``code/ts/shared/parity.json``: one copy of the
expected numbers, read by both tracks.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from shared.prompts import (
    SECTION_ORDER,
    PromptRegistry,
    buildPrompt,
    canonicalText,
    estimateTokens,
    promptHash,
    utf8ByteLength,
)

PARITY = Path(__file__).resolve().parents[2] / "ts" / "shared" / "parity.json"


def parity() -> dict[str, Any]:
    return json.loads(PARITY.read_text(encoding="utf-8"))


def test_counts_tokens_as_ceil_utf8_bytes_over_four_and_zero_for_an_empty_string() -> (
    None
):
    assert estimateTokens("") == 0
    assert estimateTokens("a") == 1
    assert estimateTokens("abcd") == 1
    assert estimateTokens("abcde") == 2
    # Eight bytes is exactly two tokens; nine bytes is three.
    assert estimateTokens("abcdefgh") == 2
    assert estimateTokens("abcdefghi") == 3
    # A four-byte character is one token, not four.
    assert estimateTokens("🦊") == 1
    # Three bytes is still one token.
    assert estimateTokens("日") == 1
    assert utf8ByteLength("日") == 3
    assert utf8ByteLength("🦊") == 4
    assert utf8ByteLength("abc") == 3


def test_orders_the_sections_the_way_the_plan_names_them() -> None:
    built = buildPrompt(
        {
            "role": "You are a triage assistant.",
            "task": "Classify the ticket.",
            "context": "The product is a ticket tracker.",
            "examples": [{"input": "It crashes", "output": "bug"}],
            "constraints": ["Answer with one label."],
            "outputFormat": '{"category": "bug" | "question"}',
        }
    )
    assert [section["name"] for section in built["sections"]] == list(SECTION_ORDER)
    assert [section["heading"] for section in built["sections"]] == [
        "## ROLE",
        "## TASK",
        "## CONTEXT",
        "## EXAMPLES",
        "## CONSTRAINTS",
        "## OUTPUT FORMAT",
    ]


def test_leaves_out_a_section_whose_part_is_missing_or_empty() -> None:
    built = buildPrompt(
        {"role": "   ", "task": "Classify the ticket.", "outputFormat": "one label"}
    )
    assert [section["name"] for section in built["sections"]] == [
        "TASK",
        "OUTPUT FORMAT",
    ]
    assert "ROLE" not in built["text"]
    assert buildPrompt({})["sections"] == []
    assert buildPrompt({})["text"] == ""
    assert buildPrompt({})["tokens"] == 0


def test_assembles_the_text_with_the_headings_and_the_blank_lines() -> None:
    built = buildPrompt(
        {"role": "You are a triage assistant.", "task": "Classify the ticket."}
    )
    assert built["text"] == (
        "## ROLE\nYou are a triage assistant.\n\n## TASK\nClassify the ticket."
    )
    plain = buildPrompt(
        {"role": "You are a triage assistant."}, {"headingStyle": "plain"}
    )
    assert plain["text"] == "ROLE\nYou are a triage assistant."
    custom = buildPrompt({"role": "You are a triage assistant."}, {"separator": "\n"})
    assert custom["text"] == "## ROLE\nYou are a triage assistant."


def test_renders_the_examples_and_the_constraints() -> None:
    built = buildPrompt(
        {
            "examples": [
                {"input": "It crashes", "output": "bug"},
                {
                    "input": "How do I export?",
                    "output": "question",
                    "note": "a question",
                },
            ],
            "constraints": ["One label only.", "  ", "No prose."],
        }
    )
    assert built["sections"][0]["text"] == (
        "Input: It crashes\nOutput: bug\n\n"
        "Input: How do I export?\nOutput: question (a question)"
    )
    assert built["sections"][1]["text"] == "- One label only.\n- No prose."


def test_reports_the_token_count_of_the_whole_prompt_and_each_sections_own() -> None:
    built = buildPrompt(
        {"role": "You are a triage assistant.", "task": "Classify the ticket."}
    )
    # The text is 65 bytes: ceil(65 / 4) = 17 tokens.
    assert utf8ByteLength(built["text"]) == 65
    assert built["tokens"] == 17
    assert built["tokens"] == estimateTokens(built["text"])
    for section in built["sections"]:
        assert section["tokens"] == estimateTokens(section["text"])
    # The section counts do not add up to the total: the headings and the blank
    # lines between the sections are counted once, in the total.
    section_sum = sum(section["tokens"] for section in built["sections"])
    assert section_sum < built["tokens"]


def test_prices_the_prompt_from_the_price_the_caller_passes_in() -> None:
    built = buildPrompt({"task": "Classify the ticket."})
    assert built["estimatedCost"] == 0
    priced = buildPrompt({"task": "Classify the ticket."}, {"pricePerMillionTokens": 3})
    # tokens / 1e6 * 3
    assert priced["estimatedCost"] == pytest.approx(
        (priced["tokens"] / 1_000_000) * 3, abs=1e-18
    )
    # The TypeScript twin raises a RangeError for these; Python's name for the
    # same thing is a ValueError, the way Appendix E does it too.
    with pytest.raises(ValueError):
        buildPrompt({"task": "x"}, {"pricePerMillionTokens": -1})
    with pytest.raises(ValueError):
        buildPrompt({"task": "x"}, {"pricePerMillionTokens": float("nan")})


def test_rejects_parts_that_are_not_parts() -> None:
    with pytest.raises(TypeError):
        buildPrompt(None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        buildPrompt({"task": 1})  # type: ignore[dict-item]
    with pytest.raises(TypeError):
        buildPrompt({"examples": [{}]})  # type: ignore[dict-item]
    with pytest.raises(TypeError):
        buildPrompt({"constraints": [1]})  # type: ignore[list-item]
    with pytest.raises(TypeError):
        buildPrompt({"task": "x"}, {"headingStyle": "fancy"})


def test_hashes_the_same_parts_to_the_same_digest_and_different_parts_to_another() -> (
    None
):
    parts = {"role": "You are a triage assistant.", "task": "Classify."}
    assert promptHash(parts) == promptHash(dict(parts))
    assert promptHash(parts) != promptHash({**parts, "task": "Classify differently."})
    assert len(promptHash(parts)) == 16
    assert all(character in "0123456789abcdef" for character in promptHash(parts))
    assert canonicalText(parts) == (
        "ROLE\nYou are a triage assistant.\nTASK\nClassify."
    )


def test_keeps_a_prompts_history_in_the_registry() -> None:
    registry = PromptRegistry()
    first = registry.register("triage", {"task": "Classify the ticket."})
    assert first["version"] == 1
    assert first["id"] == "triage"
    assert len(first["hash"]) == 16

    # Registering the same content again does not make a duplicate version.
    again = registry.register("triage", {"task": "Classify the ticket."})
    assert again["version"] == 1
    assert registry.count("triage") == 1

    # Registering different content makes the next version and keeps the old.
    second = registry.register("triage", {"task": "Classify the ticket, and say why."})
    assert second["version"] == 2
    assert second["hash"] != first["hash"]
    assert registry.count("triage") == 2
    assert [entry["version"] for entry in registry.list("triage")] == [1, 2]

    # `get` returns the latest, or a named version, or nothing at all.
    assert registry.get("triage")["version"] == 2  # type: ignore[index]
    assert registry.get("triage", 1)["version"] == 1  # type: ignore[index]
    assert registry.get("triage", 3) is None
    assert registry.get("unknown") is None

    # A second id keeps its own numbering.
    other = registry.register("answer", {"task": "Answer."})
    assert other["version"] == 1
    assert [entry["id"] for entry in registry.list()] == [
        "triage",
        "triage",
        "answer",
    ]
    assert registry.ids() == ["triage", "answer"]
    assert registry.count() == 3


def test_refuses_a_registry_entry_that_is_not_a_prompt() -> None:
    registry = PromptRegistry()
    with pytest.raises(TypeError):
        registry.register("", {"task": "x"})
    with pytest.raises(TypeError):
        registry.register("id", None)  # type: ignore[arg-type]
    with pytest.raises(TypeError):
        registry.get(1)  # type: ignore[arg-type]


def test_agrees_with_the_shared_parity_fixture_the_typescript_side_also_reads() -> None:
    fixture = parity()["prompt"]
    built = buildPrompt(fixture["parts"], {"pricePerMillionTokens": 3})
    assert built["text"] == fixture["text"]
    assert built["tokens"] == fixture["tokens"]
    assert built["estimatedCost"] == fixture["estimatedCost"]
    assert [section["name"] for section in built["sections"]] == fixture["sectionNames"]
    assert promptHash(fixture["parts"]) == parity()["hash"]
