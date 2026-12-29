import os
import subprocess
import sys
from pathlib import Path

import pytest

from bookrun.cli import RunArgs, UsageError, parse_args, resolve, run
from bookrun.target import load

PY_ROOT = Path(__file__).resolve().parent.parent


def test_parse_defaults_to_starter() -> None:
    assert parse_args("ex", ["05.1"]) == RunArgs("ex", "05.1", False)


def test_parse_rejects_malformed_exercise_id() -> None:
    with pytest.raises(UsageError):
        parse_args("ex", ["5.1"])
    with pytest.raises(UsageError, match=r"^usage: uv run ex NN\.K \[--solution\]$"):
        parse_args("ex", [])


def test_parse_reads_solution_for_labs() -> None:
    assert parse_args("lab", ["14", "--solution"]) == RunArgs("lab", "14", True)


def test_parse_rejects_exercise_id_for_lab() -> None:
    with pytest.raises(UsageError, match=r"^usage: uv run lab NN \[--solution\]$"):
        parse_args("lab", ["05.1"])


def test_resolve_points_at_starter_or_solution() -> None:
    r = Path("/r")
    assert resolve(r, RunArgs("ex", "05.1", False)) == (
        r / "exercises/05.1/tests",
        r / "exercises/05.1/starter",
    )
    assert resolve(r, RunArgs("lab", "14", True)) == (
        r / "labs/14/tests",
        r / "labs/14/solution",
    )


def test_capstone_checks_your_copy_or_a_reference_version() -> None:
    r = Path("/r")
    assert parse_args("capstone", ["3"]) == RunArgs("capstone", "3", False)
    with pytest.raises(UsageError, match=r"^usage: uv run capstone 0\.\.7 \[--solution\]$"):
        parse_args("capstone", ["8"])
    assert resolve(r, RunArgs("capstone", "3", False)) == (
        r / "capstone/tests/v3",
        r / "capstone/mine",
    )
    assert resolve(r, RunArgs("capstone", "3", True))[1] == r / "capstone/v3"


def test_project_letters_map_to_their_folders() -> None:
    r = Path("/r")
    assert parse_args("project", ["A", "--solution"]) == RunArgs("project", "A", True)
    with pytest.raises(UsageError, match=r"^usage: uv run project A\.\.I \[--solution\]$"):
        parse_args("project", ["a"])
    with pytest.raises(UsageError):
        parse_args("project", ["J"])
    assert resolve(r, RunArgs("project", "A", False)) == (
        r / "projects/a-chatbot/tests",
        r / "projects/a-chatbot/starter",
    )
    assert resolve(r, RunArgs("project", "A", True))[1] == r / "projects/a-chatbot/solution"
    assert resolve(r, RunArgs("project", "I", True))[1] == r / "projects/i-fine-tune/solution"


def test_run_returns_2_for_project_without_code(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert run(RunArgs("project", "G", False), tmp_path) == 2
    assert capsys.readouterr().err == "No project G in code/py/projects\n"


def test_invalid_ids_and_extra_arguments_never_become_paths() -> None:
    with pytest.raises(UsageError):
        parse_args("ex", ["05.1", "--solution", "--solution"])
    with pytest.raises(UsageError):
        resolve(Path("/r"), RunArgs("ex", "../x", False))


def test_run_fails_against_starter(capfd: pytest.CaptureFixture[str]) -> None:
    assert run(RunArgs("ex", "00.1", False), PY_ROOT) != 0
    capfd.readouterr()


def test_run_passes_against_solution(capfd: pytest.CaptureFixture[str]) -> None:
    assert run(RunArgs("ex", "00.1", True), PY_ROOT) == 0
    capfd.readouterr()


def test_run_returns_2_for_missing_exercise(capsys: pytest.CaptureFixture[str]) -> None:
    assert run(RunArgs("ex", "09.9", False), PY_ROOT) == 2
    assert capsys.readouterr().err == "No exercise 09.9 in code/py/exercises\n"


def test_run_returns_2_for_missing_lab(capsys: pytest.CaptureFixture[str]) -> None:
    assert run(RunArgs("lab", "99", False), PY_ROOT) == 2
    assert capsys.readouterr().err == "No lab 99 in code/py/labs\n"


def _console_script(name: str) -> str:
    return str(Path(sys.executable).parent / name)


def test_ex_console_script_really_runs() -> None:
    r = subprocess.run(
        [_console_script("ex"), "09.9"],
        cwd=PY_ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 2
    assert "No exercise 09.9 in code/py/exercises" in r.stderr


def test_lab_console_script_reports_usage() -> None:
    r = subprocess.run(
        [_console_script("lab"), "5.1"],
        cwd=PY_ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 2
    assert "usage: uv run lab NN [--solution]" in r.stderr


def test_load_requires_book_target(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BOOK_TARGET", raising=False)
    with pytest.raises(
        RuntimeError,
        match=r"^BOOK_TARGET is not set: run this through uv run ex or uv run lab$",
    ):
        load("greet")


def test_load_imports_module_from_book_target(monkeypatch: pytest.MonkeyPatch) -> None:
    target = PY_ROOT / "exercises" / "00.1" / "solution"
    monkeypatch.setenv("BOOK_TARGET", str(target))
    module = load("greet")
    assert module.__name__.endswith("greet")
    assert os.fspath(target / "greet.py") == module.__file__


def _target(tmp_path: Path, name: str, files: dict[str, str]) -> Path:
    folder = tmp_path / name
    folder.mkdir()
    for fname, body in files.items():
        (folder / fname).write_text(body)
    return folder


def test_load_resolves_sibling_imports(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = _target(
        tmp_path,
        "sib",
        {"helpers.py": "VALUE = 7\n", "main_mod.py": "from helpers import VALUE\n"},
    )
    monkeypatch.setenv("BOOK_TARGET", str(folder))
    before = list(sys.path)
    assert load("main_mod").VALUE == 7
    assert sys.path == before


def test_load_supports_dataclass_with_postponed_annotations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = _target(
        tmp_path,
        "dc",
        {
            "models.py": "from __future__ import annotations\n"
            "from dataclasses import dataclass\n\n"
            "@dataclass\nclass P:\n    x: int\n"
        },
    )
    monkeypatch.setenv("BOOK_TARGET", str(folder))
    assert load("models").P(3).x == 3


def test_load_of_same_module_name_in_two_targets_does_not_collide(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    a = _target(
        tmp_path, "a", {"mod.py": "from helpers import V\n", "helpers.py": "V = 'a'\n"}
    )
    b = _target(
        tmp_path, "b", {"mod.py": "from helpers import V\n", "helpers.py": "V = 'b'\n"}
    )
    monkeypatch.setenv("BOOK_TARGET", str(a))
    first = load("mod")
    monkeypatch.setenv("BOOK_TARGET", str(b))
    second = load("mod")
    assert (first.V, second.V) == ("a", "b")
    assert first.__name__ != second.__name__


def test_failed_load_leaves_no_trace(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = _target(tmp_path, "bad", {"boom.py": "raise ValueError('x')\n"})
    monkeypatch.setenv("BOOK_TARGET", str(folder))
    before_path, before_mods = list(sys.path), set(sys.modules)
    with pytest.raises(ValueError, match="x"):
        load("boom")
    assert sys.path == before_path
    assert set(sys.modules) == before_mods


def test_console_script_runs_from_a_subfolder() -> None:
    r = subprocess.run(
        [_console_script("ex"), "00.1", "--solution"],
        cwd=PY_ROOT / "exercises" / "00.1" / "starter",
        check=False,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_lab_console_script_runs_from_a_subfolder() -> None:
    r = subprocess.run(
        [_console_script("lab"), "00", "--solution"],
        cwd=PY_ROOT / "labs" / "00",
        check=False,
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stdout + r.stderr


def test_killed_child_maps_to_exit_1(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_run(*_a: object, **_k: object) -> subprocess.CompletedProcess[bytes]:
        return subprocess.CompletedProcess([], -9)

    monkeypatch.setattr(subprocess, "run", fake_run)
    assert run(RunArgs("ex", "00.1", True), PY_ROOT) == 1
