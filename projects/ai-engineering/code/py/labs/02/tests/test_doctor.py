from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from bookrun.target import load

_module = load("index")
run_doctor = _module.run_doctor
exit_code = _module.exit_code
render = _module.render

SECRET = "sk-test-SECRET-1234567890"


@dataclass(frozen=True)
class Result:
    code: int
    stdout: str


@dataclass(frozen=True)
class FakeEnv:
    run: Callable[[str, list[str]], Result | None]
    environ: dict[str, str]
    exists: Callable[[str], bool]
    port_open: Callable[[str, int], bool]
    http_status: Callable[[str], int | None]


def fake_env(
    commands: dict[str, Result | None | str] | None = None,
    environ: dict[str, str] | None = None,
    ollama: int | None = None,
) -> FakeEnv:
    """A machine where every required tool is fine and nothing optional exists."""
    table: dict[str, Result | None | str] = {
        "node --version": Result(0, "v26.13.0\n"),
        "pnpm --version": Result(0, "12.18.0\n"),
        "python3 --version": Result(0, "Python 3.13.1\n"),
        "uv --version": Result(0, "uv 0.13.4\n"),
        "git --version": Result(0, "git version 2.50.0\n"),
        **(commands or {}),
    }

    def run(cmd: str, args: list[str]) -> Result | None:
        answer = table.get(" ".join([cmd, *args]))
        if answer == "throw":
            raise RuntimeError("probe exploded")
        assert not isinstance(answer, str)
        return answer

    def exists(path: str) -> bool:
        return path == "compose.yaml"

    def port_open(host: str, port: int) -> bool:
        return False

    def http_status(url: str) -> int | None:
        return ollama

    return FakeEnv(
        run=run,
        environ=environ or {},
        exists=exists,
        port_open=port_open,
        http_status=http_status,
    )


def by_name(checks: list[Any], name: str) -> Any:
    for found in checks:
        if found["name"] == name:
            return found
    raise AssertionError(f"no check named {name}")


def test_checkpoint_1_required_tools():
    ok = run_doctor(fake_env())
    for name in ["node", "pnpm", "python", "uv", "git"]:
        assert by_name(ok, name)["status"] == "ok"
    no_pnpm = run_doctor(fake_env({"pnpm --version": None}))
    assert by_name(no_pnpm, "pnpm")["status"] == "missing"
    assert by_name(no_pnpm, "pnpm")["nextStep"] != ""
    old_node = run_doctor(fake_env({"node --version": Result(0, "v24.2.0\n")}))
    assert by_name(old_node, "node")["status"] == "error"
    wrong = run_doctor(fake_env({"python3 --version": Result(0, "Python 3.11.9\n")}))
    assert by_name(wrong, "python")["status"] == "error"


def test_uv_can_supply_python_when_the_system_python_differs():
    checks = run_doctor(
        fake_env(
            {
                "python3 --version": Result(0, "Python 3.15.2\n"),
                "uv python find 3.13": Result(0, "/x/python3.13\n"),
            }
        )
    )
    assert by_name(checks, "python")["status"] == "ok"
    assert exit_code(checks) == 0


def test_doctor_missing_tools_reports_not_crashes():
    checks = run_doctor(fake_env())
    for name in [
        "docker",
        "ollama",
        "jupyter",
        "deno-kernel",
        "codespaces",
        "anthropic-key",
        "openai-key",
    ]:
        found = by_name(checks, name)
        assert found["status"] == "optional-missing", name
        assert found["nextStep"] != "", name
        assert found["detail"] != "", name
    assert exit_code(checks) == 0
    text = render(checks)
    assert "docker" in text
    assert "None" not in text
    assert "nan" not in text.lower()


def test_installed_docker_with_daemon_down_and_ollama_without_server():
    docker = {
        "docker --version": Result(0, "Docker version 29.1.0\n"),
        "ollama --version": Result(0, "ollama version 0.40.16\n"),
    }
    down = run_doctor(fake_env({**docker, "docker info": Result(1, "")}))
    assert by_name(down, "docker")["status"] == "optional-missing"
    assert "daemon" in by_name(down, "docker")["detail"]
    assert by_name(down, "ollama")["status"] == "optional-missing"
    assert "ollama serve" in by_name(down, "ollama")["nextStep"]
    up = run_doctor(fake_env({**docker, "docker info": Result(0, "ok")}, ollama=200))
    assert by_name(up, "docker")["status"] == "ok"
    assert by_name(up, "ollama")["status"] == "ok"


def test_a_probe_that_raises_is_reported_not_raised():
    checks = run_doctor(
        fake_env({"docker --version": "throw", "uv --version": "throw"})
    )
    assert by_name(checks, "docker")["status"] == "optional-missing"
    assert by_name(checks, "uv")["status"] == "missing"
    assert exit_code(checks) == 1


def test_doctor_required_missing_exits_1():
    for command in [
        "node --version",
        "pnpm --version",
        "python3 --version",
        "uv --version",
        "git --version",
    ]:
        checks = run_doctor(fake_env({command: None}))
        assert exit_code(checks) == 1, command
        assert "next:" in render(checks)


def test_python_fallback_when_python3_is_absent():
    checks = run_doctor(
        fake_env(
            {
                "python3 --version": None,
                "python --version": Result(0, "Python 3.13.0\n"),
            }
        )
    )
    assert by_name(checks, "python")["status"] == "ok"


def test_doctor_never_prints_key_values():
    env = fake_env(
        environ={
            "ANTHROPIC_API_KEY": SECRET,
            "OPENAI_API_KEY": SECRET + "-two",
            "CODESPACES": "true",
        }
    )
    checks = run_doctor(env)
    assert by_name(checks, "anthropic-key")["status"] == "ok"
    assert by_name(checks, "openai-key")["status"] == "ok"
    assert by_name(checks, "codespaces")["status"] == "ok"
    everything = repr(checks) + render(checks)
    assert "SECRET" not in everything
    assert "sk-test" not in everything


def test_an_empty_key_counts_as_absent():
    checks = run_doctor(fake_env(environ={"ANTHROPIC_API_KEY": "  "}))
    assert by_name(checks, "anthropic-key")["status"] == "optional-missing"
