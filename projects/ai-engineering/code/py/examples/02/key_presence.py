"""A key is reported as present or absent. Its value never reaches the output."""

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
class Machine:
    run: Callable[[str, list[str]], None]
    environ: dict[str, str]
    exists: Callable[[str], bool]
    port_open: Callable[[str, int], bool]
    http_status: Callable[[str], int | None]


# region keys
FAKE_KEY = "sk-fake-not-a-real-key-0000"  # EXAMPLE value, not a credential

machine = Machine(
    run=lambda cmd, args: None,  # nothing installed; only the keys matter here
    environ={"ANTHROPIC_API_KEY": FAKE_KEY},  # OPENAI_API_KEY is left unset
    exists=lambda path: False,
    port_open=lambda host, port: False,
    http_status=lambda url: None,
)
# endregion keys

text = doctor.render(doctor.run_doctor(machine))
print("\n".join(line for line in text.split("\n") if "-key" in line))
print(f"value in output: {str(FAKE_KEY in text).lower()}")
