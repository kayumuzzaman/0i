"""Offline test for Project C's "Run it" snippet (no key, no network)."""

import runpy
from pathlib import Path

from _pytest.capture import CaptureFixture


def test_prints_answer_citations_and_recommendations(capsys: CaptureFixture[str]) -> None:
    runpy.run_path(str(Path(__file__).with_name("evaluate.py")))
    lines: list[str] = capsys.readouterr().out.strip().splitlines()
    assert len(lines) == 3
    assert lines[0].strip()
    assert lines[1].startswith("[")
    assert lines[2].startswith("[")
