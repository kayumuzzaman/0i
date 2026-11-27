import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["temperature", "penalty", "context", "truncation"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "05" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
    )
    expected = (ROOT / "examples" / "05" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert (
        expected == (ROOT.parent / "ts" / "examples" / "05" / f"{name}.txt").read_text()
    )
