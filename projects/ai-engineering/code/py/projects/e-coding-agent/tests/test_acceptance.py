"""Project E Acceptance Tests: Mini Coding Agent (Python track)."""

from __future__ import annotations

from typing import Any

import pytest

from bookrun.target import load
from shared.agents import MockAgentProvider
from shared.sandbox import SandboxOptions, create_sandbox

agent_mod = load("agent")

BUGGY = "def add(a: int, b: int) -> int:\n    return a - b  # BUG!\n"
TEST_SRC = (
    "import sys, os, unittest\n"
    "sys.path.insert(0, os.getcwd())\n"
    "from src.math import add\n"
    "class AddTests(unittest.TestCase):\n"
    "    def test_add(self):\n"
    "        self.assertEqual(add(2, 2), 4)\n"
    "        self.assertEqual(add(3, 2), 5)\n"
)
CORRECT_REPLY = (
    "I inspected the failing test. Replace the target file with:\n"
    "```python\n"
    "def add(a: int, b: int) -> int:\n"
    "    return a + b\n"
    "```\n"
)
TEXT_ONLY_REPLY = (
    "The fix returns a + b (see the comment):\n"
    "```python\n"
    "def add(a: int, b: int) -> int:\n"
    "    return a - b  # a + b\n"
    "```\n"
)
DIFFERENT_REPLY = (
    "A different but correct implementation:\n"
    "```python\n"
    "def add(a: int, b: int) -> int:\n"
    "    return b + a\n"
    "```\n"
)

open_sandboxes: list[Any] = []


@pytest.fixture
def sandbox() -> Any:
    box = create_sandbox(SandboxOptions(timeout_ms=3000))
    open_sandboxes.append(box)
    box.write_file("src/__init__.py", "")
    box.write_file("src/math.py", BUGGY)
    box.write_file("tests/test_math.py", TEST_SRC)
    box.write_file("pyproject.toml", '[project]\nname = "math-lib"\nversion = "1.0.0"\n')
    return box


@pytest.fixture(autouse=True)
def _close_sandboxes() -> Any:
    yield
    while open_sandboxes:
        open_sandboxes.pop().close()


def provider(reply: str) -> MockAgentProvider:
    return MockAgentProvider([{"role": "assistant", "content": reply}])


def test_reads_repository_and_inspects_files(sandbox: Any) -> None:
    agent = agent_mod.MiniCodingAgent(sandbox=sandbox, provider=provider(CORRECT_REPLY))
    files = agent.read_repo()
    assert "pyproject.toml" in files
    assert "src/math.py" in files
    assert "tests/test_math.py" in files
    assert "BUG!" in agent.read_file("src/math.py")


@pytest.mark.anyio
async def test_solves_bug_and_runs_real_tests_in_sandbox(sandbox: Any) -> None:
    agent = agent_mod.MiniCodingAgent(sandbox=sandbox, provider=provider(CORRECT_REPLY))
    assert (await agent.run_tests())["exit_code"] == 1

    result = await agent.solve_bug("src/math.py")
    assert result["success"] is True
    assert result["tests_passed"] is True
    assert "return a + b" in agent.read_file("src/math.py")
    assert (await agent.run_tests())["exit_code"] == 0
    # The buggy source reached the model; the fix did not.
    assert "a - b" in result["model_input"]
    assert "return a + b" not in result["model_input"]

    text_only = agent_mod.MiniCodingAgent(
        sandbox=create_sandbox(SandboxOptions(timeout_ms=3000)),
        provider=provider(TEXT_ONLY_REPLY),
    )
    text_only.sandbox.write_file("src/__init__.py", "")
    text_only.sandbox.write_file("src/math.py", BUGGY)
    text_only.sandbox.write_file("tests/test_math.py", TEST_SRC)
    open_sandboxes.append(text_only.sandbox)
    text_result = await text_only.solve_bug("src/math.py")
    assert text_result["success"] is False
    assert "FAILED" in text_result["test_output"]

    different_sandbox = create_sandbox(SandboxOptions(timeout_ms=3000))
    open_sandboxes.append(different_sandbox)
    different_sandbox.write_file("src/__init__.py", "")
    different_sandbox.write_file("src/math.py", BUGGY)
    different_sandbox.write_file("tests/test_math.py", TEST_SRC)
    different = agent_mod.MiniCodingAgent(
        sandbox=different_sandbox, provider=provider(DIFFERENT_REPLY)
    )
    assert (await different.solve_bug("src/math.py"))["success"] is True
    assert (await different.run_tests())["exit_code"] == 0


@pytest.mark.anyio
async def test_enforces_package_allowlist_rejects_unapproved(sandbox: Any) -> None:
    agent = agent_mod.MiniCodingAgent(
        sandbox=sandbox,
        provider=provider(CORRECT_REPLY),
        allowed_packages=["pytest", "ruff"],
    )
    with pytest.raises(ValueError, match="violates dependency allowlist"):
        await agent.install_package("malicious-crypto-miner")

    # An empty allowlist forbids every package. It does not mean "use the defaults".
    closed = agent_mod.MiniCodingAgent(
        sandbox=sandbox, provider=provider(CORRECT_REPLY), allowed_packages=[]
    )
    with pytest.raises(ValueError, match="violates dependency allowlist"):
        await closed.install_package("ruff")


@pytest.mark.anyio
async def test_requires_human_approval_for_risky_actions(sandbox: Any) -> None:
    prompted = False
    approved = False

    def on_approval(req: dict[str, str]) -> bool:
        nonlocal prompted
        prompted = True
        assert req["risk"] == "HIGH"
        return approved

    agent = agent_mod.MiniCodingAgent(
        sandbox=sandbox, provider=provider(CORRECT_REPLY), on_approval=on_approval
    )
    approved = False
    assert await agent.push_remote() is False
    assert prompted is True

    prompted = False
    approved = True
    assert await agent.delete_file("src/math.py") is True
    assert prompted is True
    assert "src/math.py" not in agent.read_repo()
