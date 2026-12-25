"""Tests for Chapter 39 examples (Lore Agent & Idempotency)."""

import importlib.util
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

PY_ROOT = Path(__file__).resolve().parent.parent


def test_chapter39_example_output_matches_recorded_txt() -> None:
    repo_root = Path(__file__).resolve().parent.parent.parent.parent
    py_script = repo_root / "code" / "py" / "examples" / "39" / "lore_agent.py"
    expected_txt = repo_root / "code" / "py" / "examples" / "39" / "lore_agent.txt"

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def _gated_agent() -> tuple[Any, list[dict[str, Any]]]:
    """An agent with one gated tool; the list holds the arguments of each real run."""
    spec = importlib.util.spec_from_file_location(
        "chapter39_lore_agent", PY_ROOT / "examples" / "39" / "lore_agent.py"
    )
    assert spec is not None and spec.loader is not None
    mod: Any = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    agent = mod.LoreAgent()
    calls: list[dict[str, Any]] = []

    def drop(args: dict[str, Any], _dry_run: bool) -> str:
        calls.append(args)
        return f"Dropped {args['db']}"

    agent.register_tool(mod.ToolDefinition("drop", "Drop a database", True, drop))
    return agent, calls


def test_refuses_a_tool_that_requires_approval_until_these_arguments_are_approved() -> None:
    agent, calls = _gated_agent()
    refused = agent.execute_action("drop", {"db": "prod"}, "k1")
    assert refused["executed"] is False
    assert "[REFUSED]" in refused["result"]

    # An approval for other arguments does not count.
    agent.approve("drop", {"db": "staging"})
    assert agent.execute_action("drop", {"db": "prod"}, "k1")["executed"] is False
    assert calls == []

    agent.approve("drop", {"db": "prod"})
    done = agent.execute_action("drop", {"db": "prod"}, "k1")
    assert done == {"executed": True, "result": "Dropped prod", "fromCache": False}

    # The approval is used up: a new key needs a new approval.
    assert agent.execute_action("drop", {"db": "prod"}, "k2")["executed"] is False
    assert calls == [{"db": "prod"}]


def test_refuses_an_idempotency_key_that_comes_back_with_other_arguments() -> None:
    agent, calls = _gated_agent()
    agent.approve("drop", {"db": "prod", "force": True})
    agent.execute_action("drop", {"db": "prod", "force": True}, "k")
    agent.approve("drop", {"db": "other"})
    with pytest.raises(ValueError, match="different payload"):
        agent.execute_action("drop", {"db": "other"}, "k")
    # The order of the keys does not make another payload.
    replay = agent.execute_action("drop", {"force": True, "db": "prod"}, "k")
    assert replay["fromCache"] is True
    assert len(calls) == 1
