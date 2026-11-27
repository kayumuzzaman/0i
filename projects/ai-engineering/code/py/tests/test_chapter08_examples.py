import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
ENV = {**os.environ, "LIVE": ""}


@pytest.mark.parametrize("name", ["effort-request", "reasoning-cost"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "08" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
        env=ENV,
    )
    expected = (ROOT / "examples" / "08" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert (
        expected == (ROOT.parent / "ts" / "examples" / "08" / f"{name}.txt").read_text()
    )


def test_lab_replay_matches_recording_and_track_parity() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "labs" / "08" / "run.py"), "--solution"],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
        env=ENV,
    )
    expected = (ROOT / "labs" / "08" / "run.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (ROOT.parent / "ts" / "labs" / "08" / "run.txt").read_text()
