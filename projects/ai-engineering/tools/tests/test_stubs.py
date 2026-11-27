from bookkit.model import load_book
from bookkit.stubs import create_stubs
from bookkit.urls import find_root_absolute
from conftest import make_root


def _mutate(d):
    d["projects"] = [{"id": "pA", "letter": "A", "title": "Chat & \"Bot\"", "slug": "a-chat", "part": "p0", "hours": 1,
                      "requires": [], "milestone": "M3", "status": "stub"}]
    d["capstone"] = [
        {"id": "v0", "chapter": "c2", "title": "V0", "hours": 1, "requires": [], "milestone": "M10", "status": "stub"},
        {"id": "v1", "chapter": "c2", "title": "V1", "hours": 1, "requires": [], "milestone": "M10", "status": "stub"},
    ]
    d["chapters"][1]["versions"] = ["v0", "v1"]
    d["appendices"] = [{"id": "aA", "letter": "A", "title": "Appx", "slug": "a-appx", "hours": 0, "milestone": "M14",
                        "status": "stub"}]
    d["pages"] = [
        {"id": "home", "title": "Home", "path": "index.html", "milestone": "M0", "status": "draft"},
        {"id": "run-the-code", "title": "Run the code", "path": "run-the-code.html", "milestone": "M0", "status": "draft"},
        {"id": "map", "title": "Map", "path": "map.html", "milestone": "M14", "status": "stub"},
    ]


def _setup(tmp_path):
    root = make_root(tmp_path, _mutate)
    return root, load_book(root)


def test_creates_page_per_item(tmp_path):
    root, book = _setup(tmp_path)
    created = create_stubs(root, book)
    assert sorted(created) == [
        "appendix/a-appx.html", "chapters/01-a.html", "chapters/02-b.html", "map.html",
        "parts/00-orientation.html", "projects/a-chat.html",
    ]
    assert not (root / "index.html").exists() and not (root / "run-the-code.html").exists()
    assert create_stubs(root, book) == []


def test_never_overwrites(tmp_path):
    root, book = _setup(tmp_path)
    (root / "chapters").mkdir()
    (root / "chapters" / "01-a.html").write_text("custom")
    created = create_stubs(root, book)
    assert "chapters/01-a.html" not in created
    assert (root / "chapters" / "01-a.html").read_text() == "custom"


def test_stub_has_noindex_and_banner_with_milestone(tmp_path):
    root, book = _setup(tmp_path)
    create_stubs(root, book)
    html = (root / "map.html").read_text()
    assert '<meta name="robots" content="noindex">' in html
    assert '<p class="stub-banner" role="note">Coming in M14. This page is a placeholder.</p>' in html
    assert '<body data-item="map">' in html
    assert '<a class="zi-skip skip-link" href="#main">Skip to content</a>' in html
    assert html.index("skip-link") < html.index("sync:header")
    # the capstone host page uses the chapter, not a version
    chapter = (root / "chapters" / "02-b.html").read_text()
    assert '<body data-item="c2">' in chapter and "Coming in M2." in chapter


def test_stub_escapes_values(tmp_path):
    root, book = _setup(tmp_path)
    create_stubs(root, book)
    html = (root / "projects" / "a-chat.html").read_text()
    assert "Chat &amp; &quot;Bot&quot;" in html
    assert "Chat & " not in html


def test_stub_links_are_relative(tmp_path):
    root, book = _setup(tmp_path)
    create_stubs(root, book)
    for f in root.rglob("*.html"):
        assert find_root_absolute(f.read_text()) == []
    assert 'href="../assets/css/book.css"' in (root / "chapters" / "01-a.html").read_text()
    assert 'href="assets/css/book.css"' in (root / "map.html").read_text()


def test_stub_robots_and_banner_live_in_sync_regions(tmp_path):
    root, book = _setup(tmp_path)
    create_stubs(root, book)
    html = (root / "map.html").read_text()
    assert '<!-- sync:robots --><meta name="robots" content="noindex">\n<!-- /sync:robots -->' in html
    assert html.index("sync:robots") < html.index("</head>")
    banner = '<p class="stub-banner" role="note">Coming in M14. This page is a placeholder.</p>'
    assert f"<!-- sync:status-banner -->{banner}\n<!-- /sync:status-banner -->" in html
    assert html.index("<main") < html.index("sync:status-banner") < html.index("<h1>")
    assert "Coming in" not in html.split("</head>")[0]


def test_draft_page_has_empty_status_regions(tmp_path):
    def draft(d):
        _mutate(d)
        d["pages"][2]["status"] = "draft"

    root = make_root(tmp_path, draft)
    create_stubs(root, load_book(root))
    html = (root / "map.html").read_text()
    assert "<!-- sync:robots --><!-- /sync:robots -->" in html
    assert "<!-- sync:status-banner --><!-- /sync:status-banner -->" in html
