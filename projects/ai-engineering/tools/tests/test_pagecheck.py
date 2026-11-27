from bookkit.model import load_book
from bookkit.pagecheck import check_pages
from conftest import REPO, make_root


def _mutate(d):
    d["pages"] = [
        {"id": "home", "title": "Home", "path": "index.html", "milestone": "M0", "status": "draft"},
        {"id": "map", "title": "Done", "path": "map.html", "milestone": "M0", "status": "finished"},
    ]
    d["chapters"][1]["status"] = "finished"


def _setup(tmp_path, files=None):
    root = make_root(tmp_path, _mutate)
    book = load_book(root)
    pages = {
        "index.html": "<h1>Home</h1>",
        "map.html": '<h1 id="main">Done</h1><h2 id="sec">S</h2>',
        "parts/00-orientation.html": "",
        "chapters/01-a.html": "",
        "chapters/02-b.html": '<h2 id="here">x</h2>',
    }
    pages.update(files or {})
    for rel, text in pages.items():
        f = root / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text, encoding="utf-8")
    return root, book


def codes(root, book):
    return [p.code for p in check_pages(root, book, final=False)]


def test_clean_fixture_passes(tmp_path):
    root, book = _setup(tmp_path)
    assert check_pages(root, book, final=False) == []


def test_missing_page_flagged(tmp_path):
    root, book = _setup(tmp_path)
    (root / "map.html").unlink()
    problems = check_pages(root, book, final=False)
    assert [(p.code, p.where) for p in problems] == [("page-missing", "map.html")]


def test_root_absolute_flagged(tmp_path):
    root, book = _setup(tmp_path, {"index.html": '<a href="/chapters/01-a.html">x</a>'})
    assert codes(root, book) == ["root-absolute-url"]


def test_broken_link_flagged(tmp_path):
    root, book = _setup(tmp_path, {"chapters/01-a.html": '<a href="../chapters/99-x.html">x</a>'})
    problems = check_pages(root, book, final=False)
    assert [(p.code, p.where) for p in problems] == [("broken-link", "chapters/01-a.html")]


def test_query_ignored_and_external_skipped(tmp_path):
    html = ('<a href="map.html?lang=py">a</a><a href="https://example.com/x">b</a>'
            '<a href="mailto:a@b.c">c</a><a href="//cdn.example.com/x">d</a>')
    root, book = _setup(tmp_path, {"index.html": html})
    assert codes(root, book) == []


def test_fragment_into_stub_skipped_but_into_finished_checked(tmp_path):
    html = ('<a href="chapters/01-a.html#nope">stub</a>'          # stub page: skipped
            '<a href="map.html#sec">ok</a>'
            '<a href="map.html#missing">bad</a>'
            '<a href="#nowhere">self</a>')                         # index is draft: skipped
    root, book = _setup(tmp_path, {"index.html": html})
    problems = check_pages(root, book, final=False)
    assert [p.code for p in problems] == ["broken-fragment"]
    assert "#missing" in problems[0].message


def test_fragment_on_own_finished_page_checked(tmp_path):
    root, book = _setup(tmp_path, {"map.html": '<h1 id="main">x</h1><a href="#main">a</a><a href="#gone">b</a>'})
    assert codes(root, book) == ["broken-fragment"]


def test_link_escaping_root_is_broken(tmp_path):
    root, book = _setup(tmp_path, {"index.html": '<a href="../outside.html">x</a>'})
    assert codes(root, book) == ["broken-link"]


def test_sibling_project_links_are_allowed(tmp_path):
    """The drawer's four relative sibling links are valid; the escape guard is exact."""
    links = "".join(f'<a href="../../{slug}/index.html">{slug}</a>' for slug in (
        "system-design", "authentication-and-security", "sql-and-nosql", "url-to-pixels"))
    root, book = _setup(tmp_path, {"chapters/01-a.html": links})
    assert codes(root, book) == []


def test_rendered_drawer_book_links_use_the_allowed_sibling_escapes():
    """The NAV3 drawer emits five relative sibling links pagecheck accepts."""
    import posixpath
    import re

    from bookkit.model import load_book
    from bookkit.regions import Region
    from bookkit.render import render_region
    from bookkit.facts import load_facts
    from bookkit.roadmaps import load_roadmap
    from bookkit.pagecheck import _is_sibling_project_link

    book, roadmap = load_book(REPO), load_roadmap(REPO)
    facts = load_facts(REPO)
    page = "chapters/05-sampling-and-the-context-window.html"
    html = render_region(book, roadmap, facts, page, Region("header", {}, 0, 0, ""))
    hrefs = [m for m in re.findall(r'<a href="([^"]+)" data-book=', html)]
    assert len(hrefs) == 5
    for href in hrefs:
        resolved = posixpath.normpath(posixpath.join(posixpath.dirname(page), href))
        # The first link is this book's own home; the other four escape into
        # sibling slugs, which is the only escape pagecheck permits.
        if resolved == "index.html":
            continue
        assert resolved.startswith("..") and _is_sibling_project_link(resolved), href
    assert check_pages(REPO, book, final=False) == []


def test_non_sibling_project_escape_is_broken(tmp_path):
    root, book = _setup(tmp_path, {"chapters/01-a.html": '<a href="../../another-project/index.html">x</a>'})
    assert codes(root, book) == ["broken-link"]


def test_bad_encoding_is_a_problem_not_a_traceback(tmp_path):
    root, book = _setup(tmp_path)
    (root / "index.html").write_bytes(b"\xff\xfe\x00bad")
    assert codes(root, book) == ["page-encoding"]


def _ex(root, lang, kind, name, parts=("starter", "solution", "tests")):
    for part in parts:
        (root / "code" / lang / kind / name / part).mkdir(parents=True)


def test_exercise_structure_requires_both_languages(tmp_path):
    root, book = _setup(tmp_path)
    _ex(root, "ts", "exercises", "00.1")
    problems = check_pages(root, book, final=False)
    assert [p.code for p in problems] == ["exercise-structure"]
    assert "00.1" in problems[0].message and "py" in problems[0].message


def test_exercise_structure_requires_all_three_folders(tmp_path):
    root, book = _setup(tmp_path)
    _ex(root, "ts", "labs", "03")
    _ex(root, "py", "labs", "03", parts=("starter", "tests"))
    problems = check_pages(root, book, final=False)
    assert [p.code for p in problems] == ["exercise-structure"]
    assert "solution" in problems[0].message


def test_exercise_structure_ok_and_no_code_tree_ok(tmp_path):
    root, book = _setup(tmp_path)
    assert codes(root, book) == []
    for lang in ("ts", "py"):
        _ex(root, lang, "exercises", "00.1")
        _ex(root, lang, "labs", "00")
    assert codes(root, book) == []


def test_real_site_pages_pass():
    book = load_book(REPO)
    assert check_pages(REPO, book, final=False) == []
