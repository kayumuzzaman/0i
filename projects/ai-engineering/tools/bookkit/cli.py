"""Command-line entry point for the book tooling."""

import argparse
import os
import sys
from datetime import date
from pathlib import Path

from bookkit.checks import Problem, check_facts_rendered, check_integrity, check_paths
from bookkit.facts import check_facts, load_facts
from bookkit.model import BookError, load_book
from bookkit.pagecheck import check_pages
from bookkit.regions import Region
from bookkit.render import render_book_data, render_region
from bookkit.roadmaps import (
    fetch_roadmap, load_roadmap, load_snapshot_topics, refresh_snapshots, roadmap_problems)
from bookkit.search import render_search_data
from bookkit.sync import sync_site
from bookkit.stubs import create_stubs

REPO_ROOT = Path(__file__).resolve().parents[2]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="book.py", description="Book tooling.")
    sub = parser.add_subparsers(dest="command", required=True)
    check = sub.add_parser("check", help="validate the book")
    check.add_argument("--final", action="store_true", help="enforce release-only rules")
    sync = sub.add_parser("sync", help="regenerate sync regions")
    sync.add_argument("--check", action="store_true", help="exit 1 on drift, change nothing")
    sub.add_parser("stubs", help="create missing stub pages")
    sub.add_parser("fetch-roadmaps", help="refresh roadmap data")
    return parser


def main(argv: list[str]) -> int:
    parser = build_parser()
    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:
        return exc.code if isinstance(exc.code, int) else 2
    if args.command == "check":
        return _check(_root(), final=args.final)
    if args.command == "stubs":
        return _stubs(_root())
    if args.command == "sync":
        return _sync(_root(), check_only=args.check)
    if args.command == "fetch-roadmaps":
        return _fetch_roadmaps(_root())
    return 0


def _root() -> Path:
    return Path(os.environ.get("BOOK_ROOT", REPO_ROOT))


def _print_problems(problems) -> None:
    for problem in problems:
        print(problem.format(), file=sys.stderr)


def _stubs(root: Path) -> int:
    try:
        book = load_book(root)
        created = create_stubs(root, book)
    except BookError as exc:
        _print_problems(exc.problems)
        return 1
    except OSError as exc:
        _print_problems([Problem("error", "stubs-io", f"cannot write stub pages: {exc}", exc.filename and str(exc.filename))])
        return 1
    for path in created:
        print(path)
    return 0


def _fetch_roadmaps(root: Path) -> int:
    return refresh_snapshots(root, fetch_roadmap)


def _check(root: Path, final: bool = False) -> int:
    try:
        book = load_book(root)
        facts = load_facts(root)
        problems = [*check_integrity(book), *check_paths(book), *check_pages(root, book, final)]
        # The data files are required under every root (fixtures write empty ones); a missing one is an error.
        problems += roadmap_problems(root, book, final)
        problems += check_facts(facts, date.today())  # "today" is read at run time, never stored in pages
        problems += check_facts_rendered(root, book, facts.keys())
    except BookError as exc:
        problems = exc.problems
    _print_problems(problems)
    return 1 if any(p.level == "error" for p in problems) else 0


def _sync(root: Path, check_only: bool) -> int:
    # Validate first: bad data stops here, and nothing is written (no partly-synced pages).
    try:
        book = load_book(root)
        problems = [*check_integrity(book), *check_paths(book)]
        roadmap = load_roadmap(root)
        load_snapshot_topics(root)
        facts = load_facts(root)
    except BookError as exc:
        _print_problems(exc.problems)
        return 1
    if any(p.level == "error" for p in problems):
        _print_problems(problems)
        return 1

    def renderer(page: str, region: Region) -> str:
        return render_region(book, roadmap, facts, page, region, root=root)

    try:
        generated = {"assets/data/book-data.js": render_book_data(book),
                     "assets/data/search-data.js": render_search_data(root, book, facts)}
        result = sync_site(root, book, renderer, generated, check_only)
    except BookError as exc:
        _print_problems(exc.problems)
        return 1
    except OSError as exc:
        _print_problems([Problem("error", "sync-io", f"cannot write: {exc}", exc.filename and str(exc.filename))])
        return 1
    for path in result.changed:
        if check_only:
            names = result.regions.get(path)
            print(f"DRIFT {path}: {', '.join(names)}" if names else f"DRIFT {path}")
        else:
            print(f"WROTE {path}")
    _print_problems(result.errors)
    return 1 if result.errors or (check_only and result.changed) else 0
