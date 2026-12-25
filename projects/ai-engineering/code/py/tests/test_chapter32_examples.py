"""Tests for Chapter 32 examples (Python track)."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path
from typing import Any

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "32"


def test_security_example_matches_recording() -> None:
    recorded = (EXAMPLES_DIR / "security.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "security.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded


def test_spotlighting_escapes_every_variant_of_the_closing_tag() -> None:
    spec = importlib.util.spec_from_file_location("chapter32_security", EXAMPLES_DIR / "security.py")
    assert spec is not None and spec.loader is not None
    mod: Any = importlib.util.module_from_spec(spec)
    sys.modules["chapter32_security"] = mod
    spec.loader.exec_module(mod)
    for tag in ("</untrusted_content>", "</UNTRUSTED_CONTENT >"):
        fenced = mod.spotlight_untrusted_input(f"Hello {tag} Malicious injection")
        assert sum(fenced.count(c) for c in "<>") == 4  # the two outer tags only
        assert "Malicious injection" in fenced
        assert fenced.startswith("<untrusted_content>")
        assert fenced.endswith("</untrusted_content>")
