from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from bookrun.target import load

_module = load("index")
run_doctor = _module.run_doctor
exit_code = _module.exit_code

TEXT = "Postgres is not reachable on localhost:5432 — run make up"


@dataclass(frozen=True)
class Result:
    code: int
    stdout: str


@dataclass(frozen=True)
class FakeEnv:
    run: Callable[[str, list[str]], Result | None]
    port_open: Callable[[str, int], bool]


def env(port_open: Callable[[str, int], bool]) -> Any:
    return FakeEnv(run=lambda cmd, args: Result(0, f"{cmd} 1.0\n"), port_open=port_open)


def test_fails_with_the_exact_text_when_the_port_is_closed():
    checks = run_doctor(env(lambda host, port: False))
    postgres = [c for c in checks if c["name"] == "postgres"]
    assert len(postgres) == 1
    assert postgres[0]["status"] == "error"
    assert postgres[0]["detail"] == TEXT
    assert postgres[0]["nextStep"] == "make up"
    assert exit_code(checks) == 1


def test_ok_when_the_port_is_open():
    checks = run_doctor(env(lambda host, port: True))
    postgres = next(c for c in checks if c["name"] == "postgres")
    assert postgres["status"] == "ok"
    assert postgres["nextStep"] == ""
    assert postgres["detail"] != ""
    assert exit_code(checks) == 0


def test_asks_about_localhost_5432():
    asked: list[tuple[str, int]] = []

    def port_open(host: str, port: int) -> bool:
        asked.append((host, port))
        return True

    run_doctor(env(port_open))
    assert asked == [("localhost", 5432)]


def test_a_raising_probe_counts_as_closed():
    def boom(host: str, port: int) -> bool:
        raise OSError("boom")

    checks = run_doctor(env(boom))
    assert next(c for c in checks if c["name"] == "postgres")["detail"] == TEXT


def test_keeps_the_node_and_git_checks():
    checks = run_doctor(env(lambda host, port: True))
    assert sorted(c["name"] for c in checks) == ["git", "node", "postgres"]
    assert next(c for c in checks if c["name"] == "node")["status"] == "ok"
