"""Tests for Chapter 33 examples (Python track). The TypeScript twin is in code/ts/examples/33/."""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from dataclasses import asdict
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES_DIR = ROOT / "examples" / "33"


def _load(name: str) -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        f"chapter33_{name}", EXAMPLES_DIR / f"{name}.py"
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules[f"chapter33_{name}"] = mod
    spec.loader.exec_module(mod)
    return mod


def _recorded(name: str, lang: str = "py") -> str:
    base = ROOT if lang == "py" else ROOT.parent / "ts"
    return (base / "examples" / "33" / f"{name}.txt").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("txt", "file", "section"),
    [
        ("redaction-detect", "redaction", "detect"),
        ("redaction-pseudonymise", "redaction", "pseudonymise"),
        ("redaction-measure", "redaction", "measure"),
        ("deletion-lineage", "deletion", "lineage"),
        ("deletion-forget", "deletion", "forget"),
        ("deletion-retention", "deletion", "retention"),
        ("fairness", "fairness", None),
    ],
)
def test_recorded_output_and_track_parity(
    txt: str, file: str, section: str | None
) -> None:
    args = [
        sys.executable,
        str(EXAMPLES_DIR / f"{file}.py"),
        *([section] if section else []),
    ]
    result = subprocess.run(
        args, capture_output=True, text=True, timeout=20, check=True, cwd=ROOT
    )
    assert not result.stderr
    assert result.stdout == _recorded(txt)
    assert _recorded(txt) == _recorded(txt, "ts")


def test_redaction_keeps_look_alikes() -> None:
    mod = _load("redaction")
    assert mod.luhn_valid("4111111111111111") and not mod.luhn_valid("4000123412341235")
    assert mod.ssn_valid("219-09-9999") and not mod.ssn_valid("000-12-3456")
    text, _ = mod.detect("mail a@b.example, SSN 666-12-3456, card 4111-1111-1111-1111")
    assert text == "mail <EMAIL>, SSN 666-12-3456, card <CARD>"
    # a key may hold dashes and underscores after its prefix
    assert mod.detect("key sk-ant-api03-Ab_cd-0123456789xyz!")[0] == "key <API_KEY>!"
    f = mod.Finding("EMAIL", "dana@acme.example")
    assert mod.pseudonym("k", f) == mod.pseudonym(
        "k", mod.Finding("EMAIL", "DANA@acme.example")
    )
    assert mod.pseudonym("k", f) != mod.pseudonym("k2", f)
    assert re.fullmatch(r"<EMAIL_[0-9a-f]{12}>", mod.pseudonym("k", f))


def test_forget_everywhere_and_report_what_remains() -> None:
    mod = _load("deletion")
    reg = mod.seed()
    receipt = mod.forget(reg, "u-77192", "key", "2026-12-27")
    assert receipt.subject_ref == mod.subject_ref("key", "u-77192")
    assert "u-77192" not in json.dumps(asdict(receipt))
    assert receipt.complete is False
    assert (
        next(x for x in receipt.lines if x.store == "provider.logs").status
        == "expires by 2027-01-19"
    )
    for store in reg.stores:
        if store != "provider.logs":
            assert reg.count(store, "u-77192") == 0
    assert reg.count("postgres.messages", "u-10001") == 1
    # on the last day the provider may still hold the copy; the day after, it is gone
    mod.sweep(reg, "2027-01-19")
    assert mod.forget(reg, "u-77192", "key", "2027-01-19").complete is False
    mod.sweep(reg, "2027-01-20")
    assert mod.forget(reg, "u-77192", "key", "2027-01-20").complete is True
    with pytest.raises(KeyError, match="not in the lineage registry"):
        mod.LineageRegistry().write("nowhere", mod.Row("x", "u", "2026-01-01"))
    removed = mod.sweep(mod.seed(), "2026-12-27")
    assert removed["redis.sessions"] == 1 and removed["postgres.users"] == 0


def test_pair_count_catches_what_the_ratio_hides() -> None:
    mod = _load("fairness")
    assert mod.audit(mod.fair_model).passed
    assert mod.audit(mod.biased_model).ratio == pytest.approx(0.5)
    off = mod.audit(mod.offsetting_model)
    assert (off.ratio, off.flips, off.passed) == (1.0, 2, False)
