"""Tests for Chapter 41 examples (Lore Continuous Evals, Tracing & Drift Detection)."""

import importlib.util
import subprocess
import sys
from pathlib import Path


def _load_chapter41_module():
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "41"
        / "lore_evals.py"
    )
    spec = importlib.util.spec_from_file_location("lore_evals", str(py_script))
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["lore_evals"] = mod
    spec.loader.exec_module(mod)
    return mod


def test_chapter41_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "41"
        / "lore_evals.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "41"
        / "lore_evals.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_chapter41_eval_engine_functionality() -> None:
    mod = _load_chapter41_module()
    engine = mod.LoreEvalEngine()

    recall = engine.compute_recall_at_k(
        [["doc1", "doc2", "doc3"]],
        [["doc1", "doc2"]],
        2,
    )
    assert recall == 1.0

    context = "The Redis cluster runs on port 6379 with TLS encryption enabled."
    grounded_score, ungrounded = engine.evaluate_faithfulness(
        ["Redis runs on port 6379 with TLS."],
        context,
    )
    assert grounded_score == 1.0
    assert len(ungrounded) == 0

    diagnosis = engine.diagnose_bad_answer(
        incident_id="INC-1",
        query="What port?",
        output="Port 9092",
        claims=["Port 9092"],
        retrieved_docs=[{"id": "doc1", "similarity": 0.95, "text": "Redis runs on port 6379"}],
        prompt_context="Redis runs on port 6379",
        required_evidence=["port 6379"],
    )
    assert diagnosis.root_cause == "GENERATION_HALLUCINATION"

    alert = engine.check_drift("recall", 0.9, [0.7, 0.7, 0.7], 0.15)
    assert alert is not None
    assert alert.severity == "SEVERITY_HIGH"


def test_chapter41_does_not_report_an_improvement_as_drift() -> None:
    engine = _load_chapter41_module().LoreEvalEngine()
    assert engine.check_drift("recall", 0.8, [0.95]) is None


def test_chapter41_looks_at_the_last_50_values() -> None:
    engine = _load_chapter41_module().LoreEvalEngine()
    alert = engine.check_drift("recall", 0.92, [0.92] * 1000 + [0.1] * 50)
    assert alert is not None
    assert abs(alert.current_mean - 0.1) < 1e-5
    assert abs(alert.drift_percentage - 0.891) < 1e-3
    # Bad values that have left the window do not count any more.
    assert engine.check_drift("recall", 0.92, [0.1] * 50 + [0.92] * 50) is None


def test_chapter41_excision_is_about_the_evidence_not_the_opening() -> None:
    engine = _load_chapter41_module().LoreEvalEngine()
    head = "The ingestion queue batch size "
    diagnosis = engine.diagnose_bad_answer(
        incident_id="INC-2",
        query="Batch size?",
        output="500",
        claims=["500"],
        retrieved_docs=[{"id": "doc", "similarity": 0.95, "text": head + "is capped at 200."}],
        prompt_context=head,
        required_evidence=["capped at 200"],
    )
    assert diagnosis.root_cause == "CONTEXT_EXCISION"
