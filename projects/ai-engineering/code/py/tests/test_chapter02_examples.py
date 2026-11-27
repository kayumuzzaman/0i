import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(
    ("name", "ts_name"),
    [("fake_machine", "fake-machine"), ("key_presence", "key-presence")],
)
def test_recorded_output_and_track_parity(name: str, ts_name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "02" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
    )
    expected = (ROOT / "examples" / "02" / f"{name}.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    assert (
        expected
        == (ROOT.parent / "ts" / "examples" / "02" / f"{ts_name}.txt").read_text()
    )
