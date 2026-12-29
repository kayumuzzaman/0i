"""A correct solution must be able to pass from the starter.

The tests of an exercise, lab or project import the reader's own file. So whatever they
read from it that is not the reader's work (recorded replies, sample data, names) has to be
in the starter already. A starter that ships it empty fails a correct solution, and nothing
tells the reader why.

Three checks, on the source, for every folder with a starter, a solution and tests:

1. every name the tests read from the loaded module exists in the starter's module;
2. every method the tests call that the solution defines is at least named in the starter;
3. data the starter shares with the solution is the same, unless it is the reader's work.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

PY_ROOT = Path(__file__).resolve().parent.parent

#: Data the reader is asked to write or change, so the starter's value differs on purpose.
READERS_WORK = {
    ("exercises/03.1", "WEIGHTS"),
}


def _targets() -> list[Path]:
    return [
        d
        for base in ("exercises", "labs", "projects")
        for d in sorted((PY_ROOT / base).iterdir())
        if all((d / part).is_dir() for part in ("starter", "solution", "tests"))
    ]


def _tree(path: Path) -> ast.Module:
    return ast.parse(path.read_text(encoding="utf-8"))


def _module_names(path: Path) -> set[str]:
    names: set[str] = set()
    for node in _tree(path).body:
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
            names.add(node.name)
        elif isinstance(node, ast.Assign):
            names |= {t.id for t in node.targets if isinstance(t, ast.Name)}
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            names.add(node.target.id)
        elif isinstance(node, ast.Import | ast.ImportFrom):
            names |= {(a.asname or a.name).split(".")[0] for a in node.names}
    return names


def _data(path: Path) -> dict[str, str]:
    """Top-level UPPER_CASE or recorded values, as source trees."""
    found: dict[str, str] = {}
    for node in _tree(path).body:
        target = (
            node.targets[0]
            if isinstance(node, ast.Assign)
            else node.target
            if isinstance(node, ast.AnnAssign)
            else None
        )
        value = node.value if isinstance(node, ast.Assign | ast.AnnAssign) else None
        if not isinstance(target, ast.Name) or value is None:
            continue
        if re.fullmatch(r"[A-Z][A-Z0-9_]*|\w*record(ed|ings)\w*", target.id):
            found[target.id] = ast.dump(value)
    return found


def _loaded(node: ast.expr) -> str | None:
    """The module name in ``load("module")``, or None for any other expression."""
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "load"
        and isinstance(node.args[0], ast.Constant)
    ):
        return str(node.args[0].value)
    return None


def _names_read_from_loaded_modules(tests: Path) -> set[tuple[str, str]]:
    """``(module, name)`` for ``load("module").name`` and for ``x = load("module")``, ``x.name``."""
    read: set[tuple[str, str]] = set()
    for file in sorted(tests.glob("*.py")):
        tree = _tree(file)
        by_variable: dict[str, str] = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
                module = _loaded(node.value)
                if module is not None:
                    by_variable[node.targets[0].id] = module
        for node in ast.walk(tree):
            if not isinstance(node, ast.Attribute):
                continue
            module = _loaded(node.value)
            if module is None and isinstance(node.value, ast.Name):
                module = by_variable.get(node.value.id)
            if module is not None:
                read.add((module, node.attr))
    return read


def _methods(folder: Path) -> set[str]:
    return {
        item.name
        for file in folder.rglob("*.py")
        for node in ast.walk(_tree(file))
        if isinstance(node, ast.ClassDef)
        for item in node.body
        if isinstance(item, ast.FunctionDef | ast.AsyncFunctionDef)
        and not item.name.startswith("_")
    }


def _calls(tests: Path) -> set[str]:
    return {
        node.func.attr
        for file in tests.glob("*.py")
        for node in ast.walk(_tree(file))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
    }


def _id(folder: Path) -> str:
    return folder.relative_to(PY_ROOT).as_posix()


@pytest.mark.parametrize("folder", _targets(), ids=_id)
def test_the_starter_has_every_name_the_tests_read(folder: Path) -> None:
    missing = [
        f"{module}.py: {name}"
        for module, name in sorted(_names_read_from_loaded_modules(folder / "tests"))
        if not name.startswith("__")
        and (folder / "starter" / f"{module}.py").exists()
        and name not in _module_names(folder / "starter" / f"{module}.py")
    ]
    assert missing == [], "the tests read names the starter never gives"


@pytest.mark.parametrize("folder", _targets(), ids=_id)
def test_the_starter_names_every_method_the_tests_call(folder: Path) -> None:
    starter = "\n".join(f.read_text(encoding="utf-8") for f in (folder / "starter").rglob("*.py"))
    called = _methods(folder / "solution") & _calls(folder / "tests")
    missing = sorted(m for m in called if not re.search(rf"\b{re.escape(m)}\b", starter))
    assert missing == [], "the tests call methods the starter never mentions"


@pytest.mark.parametrize("folder", _targets(), ids=_id)
def test_the_starters_data_is_the_solutions_data(folder: Path) -> None:
    different: list[str] = []
    for file in sorted((folder / "solution").rglob("*.py")):
        starter = folder / "starter" / file.relative_to(folder / "solution")
        if not starter.exists():
            continue
        given = _data(starter)
        different += [
            f"{file.name}: {name}"
            for name, value in _data(file).items()
            if name in given
            and given[name] != value
            and (_id(folder), name) not in READERS_WORK
        ]
    assert different == [], "recorded replies or sample data differ from the solution's"
