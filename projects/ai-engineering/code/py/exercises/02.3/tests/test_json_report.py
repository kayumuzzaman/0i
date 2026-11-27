import json
from dataclasses import dataclass
from typing import Any

import pytest

from bookrun.target import load

_module = load("index")
doctor_cli = _module.doctor_cli
validate_report = _module.validate_report
render_text = _module.render_text

GOOD = {"name": "node", "status": "ok", "detail": "v26.0.0", "nextStep": ""}


def report(**over: Any) -> dict[str, Any]:
    return {
        "schemaVersion": 1,
        "ok": True,
        "checks": [GOOD, {**GOOD, "name": "git"}],
        **over,
    }


@dataclass(frozen=True)
class Result:
    code: int
    stdout: str


class FakeEnv:
    def __init__(self, missing: list[str]) -> None:
        self.missing = missing

    def run(self, cmd: str, args: list[str]) -> Result | None:
        return None if cmd in self.missing else Result(0, f"{cmd} 1.0\n")


def env(missing: list[str] | None = None) -> Any:
    return FakeEnv(missing or [])


def test_prints_a_valid_json_report_with_the_flag():
    result = doctor_cli(["--json"], env())
    assert result["code"] == 0
    parsed = json.loads(result["stdout"])
    assert parsed["schemaVersion"] == 1
    assert parsed["ok"] is True
    assert [c["name"] for c in parsed["checks"]] == ["node", "git"]
    validate_report(parsed)


def test_ok_is_false_and_the_exit_code_is_1_when_a_required_tool_is_missing():
    result = doctor_cli(["--json", "ignored"], env(["git"]))
    assert result["code"] == 1
    parsed = json.loads(result["stdout"])
    assert parsed["ok"] is False
    assert parsed["checks"][1]["status"] == "missing"


def test_prints_the_text_report_without_the_flag():
    result = doctor_cli([], env())
    assert result["code"] == 0
    assert result["stdout"] == render_text(
        [
            {"name": "node", "status": "ok", "detail": "node 1.0", "nextStep": ""},
            {"name": "git", "status": "ok", "detail": "git 1.0", "nextStep": ""},
        ]
    )


def test_accepts_a_valid_report():
    assert validate_report(report()) == report()


def test_rejects_a_value_that_is_not_an_object():
    bad_values: list[Any] = [None, 3, "x", [], ()]
    for bad in bad_values:
        with pytest.raises(ValueError, match="report"):
            validate_report(bad)


def bad_check(**over: Any) -> dict[str, Any]:
    return report(checks=[GOOD, {**GOOD, **over}])


@pytest.mark.parametrize(
    ("value", "path"),
    [
        (report(schemaVersion=2), "schemaVersion"),
        (report(schemaVersion=True), "schemaVersion"),
        (report(ok="yes"), "ok"),
        (report(checks={}), "checks"),
        (report(extra=1), "extra"),
        (bad_check(status="fine"), "checks[1].status"),
        (bad_check(name="  "), "checks[1].name"),
        (bad_check(detail=5), "checks[1].detail"),
        (bad_check(nextStep=None), "checks[1].nextStep"),
        (bad_check(status="missing", nextStep=""), "checks[1].nextStep"),
        (bad_check(extra=True), "checks[1].extra"),
        (report(checks=[GOOD, "node"]), "checks[1]"),
    ],
)
def test_names_the_path_of_the_problem(value: Any, path: str):
    with pytest.raises(ValueError) as caught:
        validate_report(value)
    assert path in str(caught.value)
