from typing import Any

import pytest

from bookrun.target import load

ex = load("index")

# Trimmed responses in each provider's documented shape. EXAMPLE values.
ANTHROPIC: dict[str, Any] = {
    "content": [
        {
            "type": "thinking",
            "thinking": "Checked the dates.\n\nCounted weekdays.",
            "signature": "sig-1",
        },
        {"type": "thinking", "thinking": "  ", "signature": "sig-2"},
        {"type": "text", "text": "23"},
    ],
    "usage": {"output_tokens": 348, "output_tokens_details": {"thinking_tokens": 312}},
}
OPENAI: dict[str, Any] = {
    "output": [
        {
            "type": "reasoning",
            "id": "rs_1",
            "summary": [
                {"type": "summary_text", "text": " Listed the constraints. "},
                {"type": "summary_text", "text": "Tried both orders."},
            ],
        },
        {"type": "message", "content": [{"type": "output_text", "text": "5"}]},
    ],
    "usage": {
        "output_tokens": 1186,
        "output_tokens_details": {"reasoning_tokens": 1024},
    },
}
GEMINI: dict[str, Any] = {
    "steps": [
        {
            "type": "thought",
            "signature": "sig",
            "summary": [{"type": "text", "text": "**Evaluating the clues**"}],
        },
        {"type": "thought", "signature": "sig-2"},
        {"type": "model_output", "content": [{"type": "text", "text": "Canberra"}]},
    ],
    "usage": {"total_output_tokens": 171, "total_thought_tokens": 297},
}


def test_reads_each_provider():
    assert ex.view_reasoning("anthropic", ANTHROPIC) == {
        "summaries": ["Checked the dates.\n\nCounted weekdays."],
        "reasoning_tokens": 312,
        "hidden": False,
    }
    assert ex.view_reasoning("openai", OPENAI) == {
        "summaries": ["Listed the constraints.", "Tried both orders."],
        "reasoning_tokens": 1024,
        "hidden": False,
    }
    assert ex.view_reasoning("gemini", GEMINI) == {
        "summaries": ["**Evaluating the clues**"],
        "reasoning_tokens": 297,
        "hidden": False,
    }


def test_billed_reasoning_without_summary_is_hidden():
    omitted = {
        "content": [
            {"type": "thinking", "thinking": "", "signature": "sig"},
            {"type": "text", "text": "408"},
        ],
        "usage": {
            "output_tokens": 90,
            "output_tokens_details": {"thinking_tokens": 86},
        },
    }
    assert ex.view_reasoning("anthropic", omitted) == {
        "summaries": [],
        "reasoning_tokens": 86,
        "hidden": True,
    }
    no_summary: dict[str, Any] = {
        "output": [{"type": "reasoning", "summary": []}],
        "usage": {"output_tokens_details": {"reasoning_tokens": 64}},
    }
    assert ex.view_reasoning("openai", no_summary)["hidden"] is True


def test_missing_usage_counts_as_zero():
    plain = {"content": [{"type": "text", "text": "Hi"}]}
    assert ex.view_reasoning("anthropic", plain) == {
        "summaries": [],
        "reasoning_tokens": 0,
        "hidden": False,
    }
    assert ex.view_reasoning("gemini", {"steps": []})["reasoning_tokens"] == 0


@pytest.mark.parametrize("bad", [None, "text", [], {"content": "x"}])
def test_rejects_malformed(bad: Any):
    with pytest.raises(ValueError):
        ex.view_reasoning("anthropic", bad)


def test_rejects_unknown_provider_and_wrong_shape():
    with pytest.raises(ValueError):
        ex.view_reasoning("mistral", ANTHROPIC)
    with pytest.raises(ValueError):
        ex.view_reasoning("openai", ANTHROPIC)
    with pytest.raises(ValueError):
        ex.view_reasoning("gemini", OPENAI)


def test_formats_exactly():
    assert (
        ex.format_reasoning({"summaries": [], "reasoning_tokens": 0, "hidden": False})
        == "No reasoning on this turn."
    )
    assert (
        ex.format_reasoning({"summaries": [], "reasoning_tokens": 1500, "hidden": True})
        == "Reasoning hidden (1500 tokens billed)."
    )
    assert ex.format_reasoning(ex.view_reasoning("anthropic", ANTHROPIC)) == (
        "Reasoning summary (312 tokens billed):\n- Checked the dates. Counted weekdays."
    )
    assert ex.format_reasoning(ex.view_reasoning("openai", OPENAI)) == (
        "Reasoning summary (1024 tokens billed):\n"
        "- Listed the constraints.\n- Tried both orders."
    )
