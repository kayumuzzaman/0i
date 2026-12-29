"""Chapter 27's recorded examples. The TypeScript twin is in ``code/ts/examples/27/``."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
NAMES = ["chat_template", "lora", "distil_set"]


def recorded(name: str) -> str:
    return (ROOT / "examples" / "27" / f"{name}.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize("name", NAMES)
def test_recorded_output_and_track_parity(name: str) -> None:
    result = subprocess.run(
        [sys.executable, str(ROOT / "examples" / "27" / f"{name}.py")],
        capture_output=True,
        text=True,
        timeout=20,
        check=True,
        cwd=ROOT,
    )
    assert result.stdout == recorded(name)
    assert not result.stderr
    assert recorded(name) == (
        ROOT.parent / "ts" / "examples" / "27" / f"{name}.txt"
    ).read_text(encoding="utf-8")


def test_the_loss_is_computed_on_the_assistant_reply_only() -> None:
    assert (
        'the text {"category":"bug","priority":"P2","route":"engineering"}<|im_end|>\\n'
        in recorded("chat_template")
    )


def test_the_parameter_count_agrees_with_the_model_card() -> None:
    out = recorded("lora")
    assert "parameters: 494,032,768 (0.49B)" in out
    assert "the same to 12 decimal places: yes" in out


def test_no_held_out_ticket_reaches_the_distillation_set() -> None:
    out = recorded("distil_set")
    assert "KES-TICKET-0081  drop  ticket is in the test split" in out
    assert "Kept 5 of 12 replies." in out
