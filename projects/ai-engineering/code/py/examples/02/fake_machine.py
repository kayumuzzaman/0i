"""A pretend laptop: the five required tools and nothing else. No real command runs."""

import importlib.util
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

spec = importlib.util.spec_from_file_location(
    "doctor_solution",
    Path(__file__).resolve().parents[2] / "labs" / "02" / "solution" / "index.py",
)
assert spec and spec.loader
doctor: Any = importlib.util.module_from_spec(spec)
spec.loader.exec_module(doctor)


@dataclass(frozen=True)
class Result:
    code: int
    stdout: str


@dataclass(frozen=True)
class Machine:
    run: Callable[[str, list[str]], Result | None]
    environ: dict[str, str]
    exists: Callable[[str], bool]
    port_open: Callable[[str, int], bool]
    http_status: Callable[[str], int | None]


# region fake
answers = {
    "node --version": "v26.13.0\n",
    "pnpm --version": "12.18.0\n",
    "python3 --version": "Python 3.13.1\n",
    "uv --version": "uv 0.13.4\n",
    "git --version": "git version 2.50.0\n",
}


def run(cmd: str, args: list[str]) -> Result | None:
    stdout = answers.get(" ".join([cmd, *args]))
    return None if stdout is None else Result(0, stdout)  # None = not installed


machine = Machine(
    run=run,
    environ={},
    exists=lambda path: True,
    port_open=lambda host, port: False,
    http_status=lambda url: None,
)
# endregion fake

checks = doctor.run_doctor(machine)
print(doctor.render(checks))
print(f"exit code: {doctor.exit_code(checks)}")
