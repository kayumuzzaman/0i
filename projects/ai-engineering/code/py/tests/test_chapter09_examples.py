import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["template", "dtype", "stream"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "09" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
    )
    expected = (ROOT / "examples" / "09" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (ROOT.parent / "ts" / "examples" / "09" / f"{name}.txt").read_text()


def test_lab_offline_run_matches_its_recorded_output() -> None:
    offline = {k: v for k, v in os.environ.items() if k != "LIVE"}
    result = subprocess.run(
        [sys.executable, str(ROOT / "labs" / "09" / "run.py"), "--solution"],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
        env=offline,
    )
    expected = (ROOT / "labs" / "09" / "run.txt").read_text()
    assert result.stdout == expected
    assert expected == (ROOT.parent / "ts" / "labs" / "09" / "run.txt").read_text()
