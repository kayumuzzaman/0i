import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("name", ["pack", "memory"])
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "11" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    expected = (ROOT / "examples" / "11" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (ROOT.parent / "ts" / "examples" / "11" / f"{name}.txt").read_text()


def test_the_packers_arithmetic_adds_up_on_paper() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "11" / "pack.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    # The system section is 31 tokens; the sources are 8, 6, 11 and 12.
    assert 31 + 8 + 6 + 11 + 12 == 68
    assert "budget 100: 68 tokens used" in result.stdout
    # 31 + 8 + 6 + 11 = 56, and 56 + 12 = 68 does not fit in 60.
    assert "budget 60: 56 tokens used" in result.stdout
    # 31 + 8 + 6 = 45, and 45 + 11 = 56 does not fit in 45.
    assert "budget 45: 45 tokens used" in result.stdout


def test_the_memory_store_really_forgets() -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "11" / "memory.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
    )
    assert "forget mem-2 -> true" in result.stdout
    assert "forget mem-2 again -> false" in result.stdout
    assert "session 2 now sees 2 facts" in result.stdout
    assert 'recall "deploys" -> 0 facts' in result.stdout


def test_lab_offline_run_matches_its_recorded_output() -> None:
    offline = {k: v for k, v in os.environ.items() if k != "LIVE"}
    result = subprocess.run(
        [sys.executable, str(ROOT / "labs" / "11" / "run.py"), "--solution"],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        env=offline,
    )
    expected = (ROOT / "labs" / "11" / "run.txt").read_text()
    assert result.stdout == expected
    assert expected == (ROOT.parent / "ts" / "labs" / "11" / "run.txt").read_text()
