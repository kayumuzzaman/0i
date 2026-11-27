import subprocess
import sys
from pathlib import Path

LAB = Path(__file__).parents[1]


def test_reference_run_matches_recording_and_typescript() -> None:
    output = subprocess.run(
        [sys.executable, str(LAB / "run.py"), "--solution"],
        capture_output=True,
        text=True,
        check=True,
        timeout=20,
    ).stdout
    expected = (LAB / "run.txt").read_text(encoding="utf-8")
    assert output == expected
    assert expected == (LAB.parents[2] / "ts" / "labs" / "03" / "run.txt").read_text(
        encoding="utf-8"
    )
