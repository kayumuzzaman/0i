import os
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

Kind = Literal["ex", "lab", "capstone", "project"]

_ID: dict[Kind, re.Pattern[str]] = {
    "ex": re.compile(r"[0-9]{2}\.[0-9]"),
    "lab": re.compile(r"[0-9]{2}"),
    "capstone": re.compile(r"[0-7]"),
    "project": re.compile(r"[A-I]"),
}
_USAGE: dict[Kind, str] = {
    "ex": "usage: uv run ex NN.K [--solution]",
    "lab": "usage: uv run lab NN [--solution]",
    "capstone": "usage: uv run capstone 0..7 [--solution]",
    "project": "usage: uv run project A..I [--solution]",
}
_FOLDER: dict[Kind, str] = {
    "ex": "exercises",
    "lab": "labs",
    "capstone": "capstone",
    "project": "projects",
}
_NOUN: dict[Kind, str] = {"ex": "exercise", "lab": "lab", "capstone": "capstone", "project": "project"}
# A part project's letter and its folder (the page slug in data/book.json).
_PROJECTS: dict[str, str] = {
    "A": "a-chatbot",
    "B": "b-triage",
    "C": "c-docs-qa",
    "D": "d-research-agent",
    "E": "e-coding-agent",
    "F": "f-voice-assistant",
    "G": "g-distil-and-serve",
    "H": "h-chatbot-to-production",
    "I": "i-fine-tune",
}

# src/bookrun/cli.py -> code/py, wherever the command is run from
PY_ROOT = Path(__file__).resolve().parents[2]


class UsageError(Exception):
    pass


@dataclass(frozen=True)
class RunArgs:
    kind: Kind
    id: str
    solution: bool


def parse_args(kind: Kind, argv: list[str]) -> RunArgs:
    if kind not in _ID:
        raise UsageError("expected ex|lab|capstone|project")
    solution = "--solution" in argv
    rest = [a for a in argv if a != "--solution"]
    if (len(argv) != (2 if solution else 1) or len(rest) != 1
            or not _ID[kind].fullmatch(rest[0])):
        raise UsageError(_USAGE[kind])
    return RunArgs(kind, rest[0], solution)


def resolve(root: Path, a: RunArgs) -> tuple[Path, Path]:
    parse_args(a.kind, [a.id, *(["--solution"] if a.solution else [])])
    base = root.resolve() / _FOLDER[a.kind]
    if a.kind == "capstone":
        return base / "tests" / f"v{a.id}", base / (f"v{a.id}" if a.solution else "mine")
    base /= _PROJECTS[a.id] if a.kind == "project" else a.id
    return base / "tests", base / ("solution" if a.solution else "starter")


def run(a: RunArgs, root: Path) -> int:
    try:
        tests_dir, target_dir = resolve(root, a)
        if not tests_dir.is_dir() or not target_dir.is_dir():
            print(
                f"No {_NOUN[a.kind]} {a.id} in code/py/{_FOLDER[a.kind]}", file=sys.stderr
            )
            return 2
        if any(not folder.resolve(strict=True).is_relative_to(root.resolve())
               for folder in (tests_dir, target_dir)):
            raise UsageError("tests and target must be directories inside code/py")
    except (UsageError, OSError, RuntimeError) as exc:
        print(exc, file=sys.stderr)
        return 2
    cmd = [
        sys.executable,
        "-m",
        "pytest",
        "-q",
        "--import-mode=importlib",
        str(tests_dir),
    ]
    env = {**os.environ, "BOOK_TARGET": str(target_dir)}
    try:
        code = subprocess.run(cmd, cwd=root, env=env, check=False).returncode
    except OSError:
        return 1
    return 1 if code < 0 else code  # a killed child (negative code) is a failure


def _main(kind: Kind) -> None:
    try:
        args = parse_args(kind, sys.argv[1:])
    except UsageError as e:
        print(e, file=sys.stderr)
        sys.exit(2)
    sys.exit(run(args, PY_ROOT))


def ex_main() -> None:
    _main("ex")


def lab_main() -> None:
    _main("lab")


def capstone_main() -> None:
    _main("capstone")


def project_main() -> None:
    _main("project")
