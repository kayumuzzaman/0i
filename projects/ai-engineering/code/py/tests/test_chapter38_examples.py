"""Tests for Chapter 38 examples (Lore RAG Pipeline)."""

import subprocess
import sys
from pathlib import Path


def test_chapter38_example_output_matches_recorded_txt() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    py_script = repo_root / "code" / "py" / "examples" / "38" / "lore_rag.py"
    expected_txt = repo_root / "code" / "py" / "examples" / "38" / "lore_rag.txt"

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_chapter38_output_does_not_claim_to_run_an_embedding_model() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "38" / "lore_rag.py"
    result = subprocess.run(
        [sys.executable, str(script)], capture_output=True, text=True, check=True
    )
    assert "Embedding Query with ONNX" not in result.stdout
    assert "no model runs" in result.stdout
