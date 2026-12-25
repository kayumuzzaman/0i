"""Tests for Chapter 43 examples (Lore Operations - Capstone v7 Operations Core)."""

import runpy
import subprocess
import sys
from pathlib import Path


def test_chapter43_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "43"
        / "lore_operations.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "43"
        / "lore_operations.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_the_stored_flag_decides_what_is_local_not_the_name() -> None:
    script = Path(__file__).resolve().parent.parent / "examples" / "43" / "lore_operations.py"
    example = runpy.run_path(str(script))
    ops = example["LoreOperationsExample"]()
    ops.register_provider("cloud_in_our_rack", True)
    ops.register_provider("openai", False)
    allowed = ["cloud_in_our_rack", "openai", "not_registered"]
    ops.configure_tenant(example["TenantQuota"]("t_gov", 1000, 0.002, allowed, True))
    assert [ops.check_policy("t_gov", name) for name in allowed] == [True, False, False]
