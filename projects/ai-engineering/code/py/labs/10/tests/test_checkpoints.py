"""Lab 10's checkpoint tests.

The TypeScript twin of this suite lives at
``code/ts/labs/10/tests/checkpoints.test.ts``; the two assert the same numbers,
so a reader who moves between the language tracks sees one score, not two.
"""

from __future__ import annotations

import math
from itertools import pairwise

import pytest

from bookrun.target import load

evaluate = load("evaluate")
triage = load("triage")
metrics = load("metrics")
prompt = load("prompt")


def test_lab_works_with_recordings_only() -> None:
    assert len(triage.TICKETS) > 0
    for ticket in triage.TICKETS:
        answer = triage.classify(ticket["text"])
        assert isinstance(answer["label"], str)
        assert len(answer["label"]) > 0
        assert 0 <= answer["confidence"] <= 1
    # A ticket with no recording is an error, not a guess.
    with pytest.raises(ValueError, match="no recording"):
        triage.classify("a ticket nobody recorded")
    # The whole lab runs: prompt, scores and versions.
    result = evaluate.run_lab()
    assert len(result["prompt"]["text"]) > 0
    assert result["report"]["total"] == len(triage.TICKETS)
    assert len(result["versions"]) >= 2


def test_prompt_builder_orders_sections() -> None:
    built = prompt.buildPrompt(
        {
            "role": "You are a triage assistant.",
            "task": "Classify the ticket.",
            "context": "Kestrel is a ticketing system.",
            "examples": [{"input": "It crashes.", "output": "bug"}],
            "constraints": ["One label."],
            "outputFormat": '{"label": "bug"}',
        }
    )
    assert [section["name"] for section in built["sections"]] == [
        "ROLE",
        "TASK",
        "CONTEXT",
        "EXAMPLES",
        "CONSTRAINTS",
        "OUTPUT FORMAT",
    ]
    # The sections appear in that order in the text too.
    positions = [built["text"].index(section["heading"]) for section in built["sections"]]
    for earlier, later in pairwise(positions):
        assert later > earlier
    # A missing or empty part contributes no section.
    sparse = prompt.buildPrompt({"task": "Classify the ticket.", "role": "  "})
    assert [section["name"] for section in sparse["sections"]] == ["TASK"]
    assert "ROLE" not in sparse["text"]
    # The token count is the estimate of the whole prompt, and the cost follows
    # the price.
    assert built["tokens"] > 0
    priced = prompt.buildPrompt(
        {"task": "Classify the ticket."}, {"pricePerMillionTokens": 3}
    )
    assert math.isclose(
        priced["estimatedCost"], (priced["tokens"] / 1_000_000) * 3, rel_tol=1e-12
    )
    assert prompt.buildPrompt({"task": "Classify the ticket."})["estimatedCost"] == 0


def test_structured_output_parses() -> None:
    parsed = triage.parse_structured_output(
        '{"label": "bug", "confidence": 0.94, "reason": "A crash is a defect."}'
    )
    assert parsed == {
        "label": "bug",
        "confidence": 0.94,
        "reason": "A crash is a defect.",
    }
    # Not JSON.
    with pytest.raises(ValueError, match="not JSON"):
        triage.parse_structured_output("bug")
    # JSON, but not an object.
    with pytest.raises(TypeError, match="not a JSON object"):
        triage.parse_structured_output('["bug"]')
    # An object with a missing field.
    with pytest.raises(TypeError, match="confidence"):
        triage.parse_structured_output('{"label": "bug"}')
    with pytest.raises(TypeError, match="confidence"):
        triage.parse_structured_output('{"label": "bug", "confidence": "high"}')
    with pytest.raises(ValueError, match="label"):
        triage.parse_structured_output('{"label": "", "confidence": 1, "reason": "x"}')


def test_metrics_match_hand_computed_values() -> None:
    """The twelve recorded tickets give, for the class "bug":

    - 4 actual bugs predicted bug        (tp = 4)
    - 1 actual bug predicted question    (fn = 1)
    - 0 non-bugs predicted bug           (fp = 0)
    - 7 non-bugs predicted non-bug       (tn = 7)

    so accuracy = 10 / 12, precision = 4 / 4 = 1, recall = 4 / 5 = 0.8 and
    F1 = 8 / 9.
    """
    pairs = evaluate.score_pairs()
    assert len(pairs) == 12
    assert metrics.countsFor(pairs, "bug") == {"tp": 4, "fp": 0, "fn": 1, "tn": 7}
    assert math.isclose(metrics.accuracy(pairs), 10 / 12, rel_tol=1e-12)
    assert math.isclose(metrics.precision(pairs, "bug"), 1.0, rel_tol=1e-12)
    assert math.isclose(metrics.recall(pairs, "bug"), 4 / 5, rel_tol=1e-12)
    assert math.isclose(metrics.f1(pairs, "bug"), 8 / 9, rel_tol=1e-12)

    # The confusion matrix, with the true labels down the rows and the columns
    # in the order bug, feature-request, question.
    matrix = metrics.confusionMatrix(pairs, ["bug", "feature-request", "question"])
    assert matrix["classes"] == ["bug", "feature-request", "question"]
    assert matrix["counts"] == [[4, 0, 1], [0, 4, 0], [0, 1, 2]]
    assert matrix["total"] == 12
    assert math.isclose(matrix["accuracy"], 10 / 12, rel_tol=1e-12)
    # macro F1 = (8/9 + 8/9 + 2/3) / 3
    assert math.isclose(matrix["macroF1"], (8 / 9 + 8 / 9 + 2 / 3) / 3, rel_tol=1e-12)

    # An empty set scores 0, never NaN.
    assert metrics.accuracy([]) == 0
    assert metrics.precision([], "bug") == 0
    assert metrics.recall([], "bug") == 0
    assert metrics.f1([], "bug") == 0


def test_prompt_registry_keeps_the_versions() -> None:
    """Registering the same content again does not create a duplicate; different
    content adds the next version and keeps the earlier ones."""
    registry = prompt.PromptRegistry()
    first = registry.register("triage", {"task": "Classify the ticket."})
    assert first["version"] == 1
    assert len(first["hash"]) == 16
    again = registry.register("triage", {"task": "Classify the ticket."})
    assert again["version"] == 1
    assert again["hash"] == first["hash"]
    second = registry.register(
        "triage", {"task": "Classify the ticket and explain why."}
    )
    assert second["version"] == 2
    assert second["hash"] != first["hash"]
    assert len(registry.list("triage")) == 2
    assert registry.count("triage") == 2
    assert registry.get("triage")["version"] == 2
    assert registry.get("triage", 1)["hash"] == first["hash"]
    assert registry.ids() == ["triage"]
