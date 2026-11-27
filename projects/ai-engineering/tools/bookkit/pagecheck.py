"""Checks over the book's HTML pages: presence, links, fragments, exercise structure."""

from __future__ import annotations

import posixpath
import re
from pathlib import Path

from bookkit.checks import Problem, _err
from bookkit.model import Book
from bookkit.urls import SIBLING_PROJECTS, find_root_absolute

_HREF_RE = re.compile(r'<a\b[^>]*?\bhref="([^"]*)"', re.I)
_ID_RE = re.compile(r'\bid="([^"]*)"')
_SCHEME_RE = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//)", re.I)
_EXERCISE_RE = re.compile(r"^\d\d\.\d$")
_LAB_RE = re.compile(r"^\d\d$")
_PARTS = ("starter", "solution", "tests")
_LANGS = ("ts", "py")


def check_pages(root: Path, book: Book, final: bool) -> list[Problem]:
    root = Path(root)
    problems: list[Problem] = []
    pages = _load_pages(root, book, problems)
    status = {p: _page_status(book, p) for p in book.page_paths()}
    for path, html in pages.items():
        for url in find_root_absolute(html):
            problems.append(_err("root-absolute-url", f"root-absolute URL {url}", path))
        problems += _check_links(root, path, html, pages, status)
    problems += _check_exercises(root)
    return problems


def _page_status(book: Book, path: str) -> str:
    return book.page_item(path).status


def _load_pages(root: Path, book: Book, problems: list[Problem]) -> dict[str, str]:
    pages: dict[str, str] = {}
    for path in book.page_paths():
        file = root / path
        if not file.is_file():
            problems.append(_err("page-missing", "the page does not exist", path))
            continue
        try:
            pages[path] = file.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            problems.append(_err("page-encoding", "page is not valid UTF-8", path))
        except OSError as exc:
            problems.append(_err("page-encoding", f"cannot read page: {exc.strerror}", path))
    return pages


def _is_sibling_project_link(resolved: str) -> bool:
    """True for `../<known-slug>/…`: a switcher link into a sibling project."""
    parts = resolved.split("/")
    return (len(parts) >= 3 and all(part == ".." for part in parts[:-2])
            and parts[-2] in SIBLING_PROJECTS)


def _check_links(root: Path, path: str, html: str, pages: dict[str, str], status: dict[str, str]) -> list[Problem]:
    problems: list[Problem] = []
    here = posixpath.dirname(path)
    for href in _HREF_RE.findall(html):
        href = href.strip()
        if not href or _SCHEME_RE.match(href) or href.startswith("/"):
            continue  # external links are out of scope; root-absolute ones are reported separately
        if re.fullmatch(r"(?:\.\./)+", href):
            continue  # the Zero Index back-link leaves this book; scripts/check-site.mjs validates it
        target, _, fragment = href.partition("#")
        target = target.partition("?")[0]
        if target:
            resolved = posixpath.normpath(posixpath.join(here, target))
            if resolved.startswith(".."):
                # The switcher's four sibling projects are built beside this book;
                # any other escape from the book root is still a broken link.
                if _is_sibling_project_link(resolved):
                    # Sibling targets only exist in the assembled site (the source
                    # tree holds unbuilt projects), so scripts/check-site.mjs is the
                    # compensating check that verifies every such link resolves.
                    continue
                problems.append(_err("broken-link", f"link {href} points at a missing file", path))
                continue
            if not (root / resolved).exists():
                problems.append(_err("broken-link", f"link {href} points at a missing file", path))
                continue
        else:
            resolved = path
        if not fragment or status.get(resolved) != "finished" or resolved not in pages:
            continue
        if fragment not in _ID_RE.findall(pages[resolved]):
            problems.append(_err("broken-fragment", f"link {href} points at a missing id #{fragment}", path))
    return problems


def _subdirs(folder: Path) -> set[str]:
    try:
        return {p.name for p in folder.iterdir() if p.is_dir()}
    except OSError:
        return set()


def _check_exercises(root: Path) -> list[Problem]:
    problems: list[Problem] = []
    for kind, pattern in (("exercises", _EXERCISE_RE), ("labs", _LAB_RE)):
        found: dict[str, set[str]] = {}
        for lang in _LANGS:
            base = root / "code" / lang / kind
            names = {n for n in _subdirs(base) if pattern.match(n)}
            found[lang] = names
            for name in sorted(names):
                for part in _PARTS:
                    if not (base / name / part).is_dir():
                        problems.append(_err(
                            "exercise-structure", f"code/{lang}/{kind}/{name} has no {part}/ folder",
                            f"code/{lang}/{kind}/{name}"))
        for lang, other in (("ts", "py"), ("py", "ts")):
            for name in sorted(found[lang] - found[other]):
                problems.append(_err(
                    "exercise-structure", f"{kind}/{name} exists in {lang} but not in {other}",
                    f"code/{lang}/{kind}/{name}"))
    return problems
