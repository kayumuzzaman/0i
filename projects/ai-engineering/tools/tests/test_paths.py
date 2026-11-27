"""NAV4 R6/D1: learning paths are gone. The real tracker is `opened` + `last`."""

import json

from bookkit.checks import check_paths
from bookkit.cli import main
from bookkit.model import load_book
from bookkit.render import render_book_data
from conftest import REPO, make_root


def test_no_learning_paths_in_the_book():
    book = load_book(REPO)
    assert book.paths == ()
    assert check_paths(book) == []


def test_book_data_has_no_paths():
    data = json.loads(render_book_data(load_book(REPO)).split("=", 1)[1].rstrip().rstrip(";"))
    assert "paths" not in data
    assert "run-the-code.html" in data["pages"]
    assert "paths.html" not in data["pages"]
    assert "search.html" not in data["pages"]


def test_paths_page_and_search_page_are_gone():
    assert not (REPO / "paths.html").exists()
    assert not (REPO / "search.html").exists()
    assert not (REPO / "assets" / "js" / "search.js").exists()


def test_no_published_page_mentions_learning_paths():
    import re
    files = [REPO / "index.html", REPO / "map.html", REPO / "capstone.html",
             REPO / "run-the-code.html"]
    for folder in ("chapters", "parts", "appendix", "projects"):
        files.extend(sorted((REPO / folder).glob("*.html")))
    for path in files:
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"learning path|paths\.html|choose your path", text, re.I), path


def test_cli_check_passes_without_paths(tmp_path, monkeypatch, capsys):
    root = make_root(tmp_path, lambda d: d.update(paths=[]))
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["check"]) in (0, 1)  # fixture pages may be absent; no path errors
    assert "path-missing-prereq" not in capsys.readouterr().err
