"""Tests for Chapter 25 examples (Vision, Images and Video)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from types import ModuleType

import pytest

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "25"
TS_DIR = Path(__file__).resolve().parents[2] / "ts" / "examples" / "25"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(f"ex25_{name}", EXAMPLES_DIR / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses look their module up here
    spec.loader.exec_module(module)
    return module


_grounding = _load("grounding")
_budget = _load("vision_budget")
box_problem, to_pixels = _grounding.box_problem, _grounding.to_pixels
claude_tokens, gemini_tile_tokens = _budget.claude_tokens, _budget.gemini_tile_tokens
openai_patch_tokens, openai_tile_tokens = _budget.openai_patch_tokens, _budget.openai_tile_tokens


@pytest.mark.parametrize("name", ["vision_budget", "grounding"])
def test_example_matches_recording_and_ts(name: str) -> None:
    recorded = (EXAMPLES_DIR / f"{name}.txt").read_text(encoding="utf-8")
    result = subprocess.run([sys.executable, str(EXAMPLES_DIR / f"{name}.py")],
                            capture_output=True, text=True, check=True)
    assert result.stdout == recorded
    assert recorded == (TS_DIR / f"{name}.txt").read_text(encoding="utf-8")


def test_token_rules_reproduce_documented_examples() -> None:
    assert openai_patch_tokens(2048, 2048) == {"size": "1600x1600", "tokens": 3000}
    assert openai_tile_tokens(2048, 2048)["tokens"] == 765
    assert claude_tokens(1920, 1080, "standard") == {"size": "1456x819", "tokens": 1560}
    assert claude_tokens(200, 200, "high")["tokens"] == 64
    assert gemini_tile_tokens(960, 540)["tiles"] == 6


def test_boxes_are_validated_before_scaling() -> None:
    assert box_problem([10, 10, 5, 20]) == "empty or inverted"
    assert box_problem([0, 0, 1001, 10]) == "outside 0-1000"
    assert to_pixels([500, 500, 1000, 1000]) == [877, 620, 1754, 1240]


def test_the_amounts_are_read_from_the_ocr_words_not_typed_in() -> None:
    labels = ["Compute", "Storage", "Subtotal", "VAT", "Total"]
    assert [_grounding.amount_for(label) for label in labels] == ["912.00", "158.40", "1,070.40", "214.08", "1,284.48"]
