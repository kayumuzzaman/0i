"""Offline check for the chapter 7 LangChain snippet."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_langchain_snippet_replays_the_recorded_reply() -> None:
    result = subprocess.run(
        [sys.executable, "snippets/07/langchain.py"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    assert result.stdout == (
        "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model."
    )
