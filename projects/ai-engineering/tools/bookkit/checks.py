"""Integrity checks over a loaded book."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from bookkit.model import Book

# `<!-- sync:fact id="..." -->`: the region that renders a registry entry.
_FACT_REGION_RE = re.compile(r'<!--\s*sync:fact\s+id="([^"]+)"')


@dataclass(frozen=True)
class Problem:
    level: Literal["error", "warning"]
    code: str
    message: str
    where: str | None = None

    def format(self) -> str:
        text = f"{self.level.upper()} [{self.code}] {self.message}"
        return f"{text} ({self.where})" if self.where else text


def _err(code: str, message: str, where: str | None = None) -> Problem:
    return Problem("error", code, message, where)


def _find_cycles(graph: dict[str, list[str]]) -> list[list[str]]:
    """DFS; each distinct cycle is reported once, as a closed path."""
    cycles: list[list[str]] = []
    seen_cycles: set[tuple[str, ...]] = set()
    done: set[str] = set()

    def visit(node: str, stack: list[str]) -> None:
        if node in stack:
            cycle = stack[stack.index(node):]
            low = cycle.index(min(cycle))
            key = tuple(cycle[low:] + cycle[:low])
            if key not in seen_cycles:
                seen_cycles.add(key)
                cycles.append(cycle + [node])
            return
        if node in done:
            return
        stack.append(node)
        for nxt in graph.get(node, []):
            if nxt in graph:
                visit(nxt, stack)
        stack.pop()
        done.add(node)

    for start in graph:
        visit(start, [])
    return cycles


def check_integrity(book: Book) -> list[Problem]:
    problems: list[Problem] = []
    items = book.all_items()

    # dup-id
    seen: set[str] = set()
    for it in items:
        if it.id in seen:
            problems.append(_err("dup-id", f"duplicate id {it.id}", it.id))
        seen.add(it.id)
    ids = {it.id for it in items}

    # dup-slug: two items would write the same page
    paths: dict[str, str] = {}
    for it in items:
        if it.kind == "capstone":
            continue
        if it.path in paths:
            problems.append(_err("dup-slug", f"{it.id} and {paths[it.path]} share the page {it.path}", it.id))
        else:
            paths[it.path] = it.id

    # chapter-numbering
    numbers = [c.number for c in book.chapters]
    if numbers != list(range(1, len(numbers) + 1)):
        problems.append(_err("chapter-numbering", f"chapter numbers must run 1..{len(numbers)} in order, got {numbers}"))

    # unknown-part
    part_ids = {p.id for p in book.parts}
    for it in (*book.chapters, *book.projects):
        if it.part not in part_ids:
            problems.append(_err("unknown-part", f"{it.id} is in unknown part {it.part}", it.id))

    # unknown-ref
    graph: dict[str, list[str]] = {}
    for it in items:
        graph[it.id] = list(it.requires)
        for ref in it.requires:
            if ref not in ids:
                problems.append(_err("unknown-ref", f"{it.id} requires unknown item {ref}", it.id))
    for cap in book.capstone:
        if not cap.path:
            problems.append(_err("unknown-ref", f"{cap.id} belongs to an unknown chapter", cap.id))
    for lp in book.paths:
        for ref in (*lp.items, *lp.starters):
            if ref not in ids:
                problems.append(_err("unknown-ref", f"path {lp.id} lists unknown item {ref}", lp.id))

    # cycle
    for cycle in _find_cycles(graph):
        problems.append(_err("cycle", "requires cycle: " + " -> ".join(cycle), cycle[0]))

    # tool-missing-language
    for tool in book.tools:
        for lang in ("ts", "py"):
            if not getattr(tool, lang).strip():
                problems.append(_err("tool-missing-language", f"tool {tool.name} has no {lang} entry", tool.name))

    return problems


def check_paths(book: Book) -> list[Problem]:
    """Learning paths were removed in NAV4 (PLAN-4 R6 / D1).

    The check used to require every item to appear on a path. With no paths,
    that rule would fail every chapter; prerequisites are still checked for
    cycles and unknown references by ``check_integrity``. Kept as a named no-op
    so the CLI and its tests keep one validation entry point.
    """
    return []


def check_facts_rendered(root: Path, book: Book, fact_ids: Iterable[str]) -> list[Problem]:
    """Every fact in the registry must be rendered by a `sync:fact` region on a page.

    A registry entry nobody renders is a claim with a source that no reader can
    see, and the Sources list of a page may promise coverage the page does not
    have. The registry is the store of truth for a volatile claim; a `sync:fact`
    region is how that claim reaches the page that makes it.
    """
    problems: list[Problem] = []
    rendered: set[str] = set()
    for path in book.page_paths():
        file = Path(root) / path
        if not file.is_file():
            continue
        try:
            html = file.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue  # the page checks report unreadable pages already
        rendered.update(_FACT_REGION_RE.findall(html))
    for fact_id in sorted(set(fact_ids) - rendered):
        problems.append(_err(
            "fact-orphan",
            f"fact {fact_id} is in the registry but no sync:fact region renders it",
            fact_id,
        ))
    return problems
