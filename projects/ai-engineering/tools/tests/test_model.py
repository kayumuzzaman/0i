import pytest

from bookkit.model import BookError, load_book
from conftest import REPO, make_root


def test_loads_min_fixture(tmp_path):
    book = load_book(make_root(tmp_path))
    assert len(book.chapters) == 2
    assert book.item("c1").path == "chapters/01-a.html"


def test_invalid_json_raises_book_error(tmp_path):
    with pytest.raises(BookError) as info:
        load_book(make_root(tmp_path, drop="chapters"))
    assert "schema" in [p.code for p in info.value.problems]


def test_missing_file_and_bad_json_are_problems(tmp_path):
    with pytest.raises(BookError) as info:
        load_book(tmp_path)
    assert info.value.problems[0].code == "missing-file"
    root = make_root(tmp_path / "x")
    (root / "data" / "book.json").write_text("{nope")
    with pytest.raises(BookError) as info:
        load_book(root)
    assert info.value.problems[0].code == "json"


def test_real_book_counts():
    book = load_book(REPO)
    assert (len(book.parts), len(book.chapters), len(book.projects)) == (10, 43, 8)
    assert (len(book.capstone), len(book.appendices), len(book.pages)) == (8, 8, 5)
    assert book.item("aA").path == "appendix/a-roadmap-map.html"
    assert book.item("v1").path == book.item("c38").path
    assert book.item("v3").part == "p9"
    assert len(book.page_paths()) == 74
    assert {i.id for i in book.items_at(book.item("c38").path)} == {"c38", "v0", "v1"}


def test_no_paths_and_hours_still_real():
    book = load_book(REPO)
    assert book.paths == ()
    assert book.path_items("app") == frozenset()
    assert book.item("c1").hours == 2.5
