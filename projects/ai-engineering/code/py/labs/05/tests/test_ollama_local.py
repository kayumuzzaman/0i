import importlib.util
import os
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location(
    "chapter05_complete_local", Path(__file__).parents[1] / "complete.py"
)
assert spec and spec.loader
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


# Tag: local. Needs Ollama running with the pinned model pulled; run with
# `LIVE=1 uv run pytest -m local labs/05/tests/test_ollama_local.py`. Skipped without LIVE=1.
@pytest.mark.local
@pytest.mark.skipif(os.environ.get("LIVE") != "1", reason="set LIVE=1 to use Ollama")
def test_pinned_model_answers_within_the_cap():
    result = helper.complete(
        helper.PROMPT,
        64,
        0,
        0.2,
        env={**os.environ, "LIVE": "1", "BACKEND": "ollama"},
    )
    assert result["text"]
    assert result["reason"] in {"stop", "length"}
