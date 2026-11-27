"""Offline test for Project B's "Run it" snippet (no key, no network)."""

import runpy
from pathlib import Path

from _pytest.capture import CaptureFixture


def test_prints_accuracy_and_macro_f1(capsys: CaptureFixture[str]) -> None:
    runpy.run_path(str(Path(__file__).with_name("evaluate.py")))
    out: str = capsys.readouterr().out
    assert "accuracy" in out
    assert "macro F1" in out
    accuracy = float(out.split("accuracy ", 1)[1].split(" ", 1)[0])
    assert 0.0 <= accuracy <= 1.0
