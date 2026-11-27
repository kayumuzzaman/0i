"""Placeholder pages for every planned page that does not exist yet."""

from __future__ import annotations

from html import escape
from pathlib import Path
from string import Template

from bookkit.model import Book
from bookkit.render import render_robots, render_status_banner
from bookkit.urls import rel_prefix

TEMPLATE_FILE = Path(__file__).resolve().parents[1] / "templates" / "page.html"
# Hand-written pages: never stubbed.
HAND_WRITTEN = frozenset({"index.html", "run-the-code.html"})


def render_page(book: Book, path: str, template: Template) -> str:
    item = book.page_item(path)
    title = escape(item.title)
    return template.substitute(
        title=title,
        description=escape(f"{item.title}, a page of From Zero to AI Engineer.", quote=True),
        prefix=rel_prefix(path),
        robots=render_robots(book, path),
        banner=render_status_banner(book, path),
        item_id=escape(item.id),
    )


def create_stubs(root: Path, book: Book) -> list[str]:
    """Write a placeholder for each planned page that is missing; never overwrites. Returns the created paths."""
    template = Template(TEMPLATE_FILE.read_text(encoding="utf-8"))
    created: list[str] = []
    for path in book.page_paths():
        target = Path(root) / path
        if path in HAND_WRITTEN or target.exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(render_page(book, path, template), encoding="utf-8")
        created.append(path)
    return created
