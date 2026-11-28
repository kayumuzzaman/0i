"""The book's data model and the loader for data/book.json."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

from bookkit.checks import Problem

Kind = Literal["part", "chapter", "project", "capstone", "appendix", "page"]
Status = Literal["stub", "draft", "finished"]

BOOK_FILE = Path("data") / "book.json"
SCHEMA_FILE = Path("data") / "schema" / "book.schema.json"


class BookError(Exception):
    def __init__(self, problems: list[Problem]):
        super().__init__("; ".join(p.message for p in problems))
        self.problems = problems


@dataclass(frozen=True)
class Hours:
    reading: float
    hands_on: float

    @property
    def total(self) -> float:
        return self.reading + self.hands_on


@dataclass(frozen=True)
class Item:
    """One thing in the book. A capstone version's `part` is its chapter's part; its `path` is its chapter's page."""

    id: str
    kind: Kind
    title: str
    slug: str
    path: str
    milestone: str
    status: Status
    requires: tuple[str, ...]
    hours: float
    tag: str | None
    part: str | None
    number: int | None
    # Project-only: the letter (A-H) and the one-line kind from the book home.
    letter: str = ""
    summary: str = ""
    # Chapter-only: the two halves of `hours` (reading + hands-on), kept apart
    # so the home can report both figures from data rather than their sum.
    reading: float = 0.0
    hands_on: float = 0.0


@dataclass(frozen=True)
class LearningPath:
    id: str
    title: str
    extends: str | None
    items: tuple[str, ...]
    starters: tuple[str, ...]


@dataclass(frozen=True)
class Tool:
    name: str
    ts: str
    py: str


@dataclass(frozen=True)
class Book:
    edition: str
    title: str
    repo_owner: str
    repo_name: str
    parts: tuple[Item, ...]
    chapters: tuple[Item, ...]
    projects: tuple[Item, ...]
    capstone: tuple[Item, ...]
    appendices: tuple[Item, ...]
    pages: tuple[Item, ...]
    paths: tuple[LearningPath, ...]
    tools: tuple[Tool, ...]

    def all_items(self) -> tuple[Item, ...]:
        return (*self.parts, *self.chapters, *self.projects, *self.capstone, *self.appendices, *self.pages)

    def item(self, item_id: str) -> Item:
        for it in self.all_items():
            if it.id == item_id:
                return it
        raise KeyError(item_id)

    def items_at(self, path: str) -> tuple[Item, ...]:
        return tuple(it for it in self.all_items() if it.path == path)

    def page_item(self, path: str) -> Item:
        """The item that owns a page. A chapter hosting capstone versions shares its page; the chapter owns it."""
        items = self.items_at(path)
        return next((i for i in items if i.kind != "capstone"), items[0])

    def page_paths(self) -> tuple[str, ...]:
        return tuple(sorted({it.path for it in self.all_items()}))

    def _path_chain(self, path_id: str) -> list[LearningPath]:
        """The path and every path it extends, nearest first; stops at unknown ids and cycles."""
        by_id = {p.id: p for p in self.paths}
        chain: list[LearningPath] = []
        seen: set[str] = set()
        current: str | None = path_id
        while current is not None and current in by_id and current not in seen:
            seen.add(current)
            chain.append(by_id[current])
            current = by_id[current].extends
        return chain

    def path_items(self, path_id: str) -> frozenset[str]:
        """The path's items with `extends` resolved. Starters are not included."""
        return frozenset(i for lp in self._path_chain(path_id) for i in lp.items)

    def path_starters(self, path_id: str) -> frozenset[str]:
        """The starters of the path and of every path it extends."""
        return frozenset(i for lp in self._path_chain(path_id) for i in lp.starters)


def _error(code: str, message: str, where: str | None = None) -> Problem:
    return Problem("error", code, message, where)


def _read_json(file: Path, label: str) -> object:
    try:
        text = file.read_text(encoding="utf-8")
    except OSError as exc:
        raise BookError([_error("missing-file", f"cannot read {label}: {exc.strerror}", str(file))]) from exc
    except UnicodeDecodeError as exc:
        raise BookError([_error("json", f"{label} is not valid UTF-8: {exc}", str(file))]) from exc
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise BookError([_error("json", f"{label} is not valid JSON: {exc}", str(file))]) from exc


def _json_path(error_path) -> str:
    return "$" + "".join(f"[{p}]" if isinstance(p, int) else f".{p}" for p in error_path)


def load_book(root: Path) -> Book:
    root = Path(root)
    schema = _read_json(root / SCHEMA_FILE, "the schema")
    data = _read_json(root / BOOK_FILE, "book.json")
    try:
        Draft202012Validator.check_schema(schema)
    except SchemaError as exc:
        raise BookError([_error("schema", f"the schema is invalid: {exc.message}", str(SCHEMA_FILE))]) from exc
    errors = sorted(Draft202012Validator(schema).iter_errors(data), key=lambda e: list(map(str, e.absolute_path)))
    if errors:
        raise BookError([_error("schema", f"{_json_path(e.absolute_path)}: {e.message}", "data/book.json") for e in errors])
    return _build(data)


def _build(d: dict) -> Book:
    parts = tuple(
        Item(p["id"], "part", p["title"], p["slug"], f"parts/{p['slug']}.html", p["milestone"], p["status"],
             (), 0.0, None, None, p["number"])
        for p in d["parts"]
    )
    chapters = tuple(
        Item(c["id"], "chapter", c["title"], c["slug"], f"chapters/{c['slug']}.html", c["milestone"], c["status"],
             tuple(c["requires"]), Hours(c["hours"]["reading"], c["hours"]["handsOn"]).total, c["tag"], c["part"],
             c["number"], reading=float(c["hours"]["reading"]), hands_on=float(c["hours"]["handsOn"]))
        for c in d["chapters"]
    )
    projects = tuple(
        Item(p["id"], "project", p["title"], p["slug"], f"projects/{p['slug']}.html", p["milestone"], p["status"],
             tuple(p["requires"]), float(p["hours"]), None, p["part"], None,
             p.get("letter", ""), p.get("kind", ""))
        for p in d["projects"]
    )
    chapter_path = {c.id: c.path for c in chapters}
    chapter_part = {c.id: c.part for c in chapters}
    capstone = tuple(
        Item(v["id"], "capstone", v["title"], "", chapter_path.get(v["chapter"], ""), v["milestone"], v["status"],
             tuple(v["requires"]), float(v["hours"]), None, chapter_part.get(v["chapter"]), None)
        for v in d["capstone"]
    )
    appendices = tuple(
        Item(a["id"], "appendix", a["title"], a["slug"], f"appendix/{a['slug']}.html", a["milestone"], a["status"],
             (), float(a["hours"]), None, None, None, letter=a.get("letter", ""))
        for a in d["appendices"]
    )
    pages = tuple(
        Item(g["id"], "page", g["title"], Path(g["path"]).stem, g["path"], g["milestone"], g["status"],
             (), 0.0, None, None, None)
        for g in d["pages"]
    )
    paths = tuple(
        LearningPath(p["id"], p["title"], p.get("extends"), tuple(p["items"]), tuple(p["starters"]))
        for p in d["paths"]
    )
    tools = tuple(Tool(t["name"], t["ts"], t["py"]) for t in d["tools"])
    return Book(d["edition"], d["title"], d["repo"]["owner"], d["repo"]["name"],
                parts, chapters, projects, capstone, appendices, pages, paths, tools)
