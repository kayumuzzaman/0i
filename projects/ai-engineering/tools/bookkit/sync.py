"""Regenerate sync regions and generated files; detect drift."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from bookkit.checks import Problem, _err
from bookkit.model import Book
from bookkit.regions import Region, RegionError, RenderError, replace_regions
from bookkit.snippets import validate_snippet_markers
from bookkit.urls import find_root_absolute


@dataclass
class SyncResult:
    changed: list[str] = field(default_factory=list)
    # Page -> the names of the regions whose body changed (document order, no repeats). Generated files have none.
    regions: dict[str, list[str]] = field(default_factory=dict)
    errors: list[Problem] = field(default_factory=list)


def _read(path: Path) -> str:
    with path.open(encoding="utf-8", newline="") as f:  # keep line endings byte-for-byte
        return f.read()


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        f.write(text)


def sync_site(
    root: Path,
    book: Book,
    renderer: Callable[[str, Region], str],
    generated: dict[str, str],
    check_only: bool,
) -> SyncResult:
    root = Path(root)
    result = SyncResult()
    for page in book.page_paths():
        file = root / page
        if not file.is_file():
            continue
        try:
            current = _read(file)
        except UnicodeDecodeError:
            result.errors.append(_err("sync-encoding", "page is not valid UTF-8", page))
            continue
        for url in find_root_absolute(current):
            result.errors.append(_err("root-absolute-url", f"root-absolute URL {url}", page))
        names: list[str] = []

        def render(r: Region, p: str = page, names: list[str] = names) -> str:
            body = renderer(p, r)
            if body != r.body and r.name not in names:
                names.append(r.name)
            return body

        try:
            validate_snippet_markers(current, page)
            updated = replace_regions(current, page, render)
        except RegionError as e:
            result.errors.append(_err("sync-markers", e.message, page))
            continue
        except RenderError as e:
            result.errors.append(_err(e.code, e.message, page))
            continue
        if updated != current:
            result.changed.append(page)
            result.regions[page] = names
            if not check_only:
                _write(file, updated)
    for rel, content in generated.items():
        file = root / rel
        if file.is_file() and _read(file) == content:
            continue
        result.changed.append(rel)
        if not check_only:
            _write(file, content)
    return result
