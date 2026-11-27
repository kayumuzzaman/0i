"""Tests for Chapter 40 examples (Lore MCP & Ambient Services)."""

import subprocess
import sys
from pathlib import Path


def test_chapter40_example_output_matches_recorded_txt() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    py_script = repo_root / "code" / "py" / "examples" / "40" / "lore_mcp.py"
    expected_txt = repo_root / "code" / "py" / "examples" / "40" / "lore_mcp.txt"

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")
