from dataclasses import dataclass
from typing import Any

import pytest

from bookrun.target import load

node_check = load("index").node_check


@dataclass(frozen=True)
class Result:
    code: int
    stdout: str


@dataclass(frozen=True)
class Node:
    version: str | None

    def run(self, cmd: str, args: list[str]) -> Result | None:
        return None if self.version is None else Result(0, self.version + "\n")


class FakeEnv:
    def __init__(self, version: str | None) -> None:
        self.run = Node(version).run


def check(version: str | None, argv: list[str] | None = None) -> Any:
    env: Any = FakeEnv(version)
    return node_check(env) if argv is None else node_check(env, argv)


def test_keeps_26_as_the_default_minimum():
    assert check("v26.0.0")["status"] == "ok"
    old = check("v25.9.0", [])
    assert old["status"] == "error"
    assert "26" in old["detail"]
    assert old["nextStep"] != ""


def test_takes_the_minimum_from_the_flag():
    assert check("v24.1.0", ["--min-node=24"])["status"] == "ok"
    old = check("v23.9.0", ["--min-node=24"])
    assert old["status"] == "error"
    assert "24" in old["detail"]
    too_new = check("v26.13.0", ["--min-node=30"])
    assert too_new["status"] == "error"
    assert "30" in too_new["detail"]


def test_ignores_other_tokens():
    assert check("v25.0.0", ["--json", "--min-node=25", "x"])["status"] == "ok"


def test_reports_a_missing_node():
    found = check(None, ["--min-node=24"])
    assert found["status"] == "missing"
    assert found["nextStep"] != ""


def test_rejects_a_bad_minimum_naming_the_flag():
    for bad in ["abc", "0", "-1", "+5", "2.5", "1e2", "0x10", "24x", " 24", "24 ", "24\n", "²", "٢٤", ""]:
        with pytest.raises(ValueError, match="--min-node"):
            check("v26.0.0", [f"--min-node={bad}"])
