from bookkit.model import load_book
from bookkit.regions import RenderError
from bookkit.sync import sync_site
from conftest import make_root


def setup(tmp_path, body="old"):
    root = make_root(tmp_path)
    book = load_book(root)
    paths = book.page_paths()
    for p in paths:
        f = root / p
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(f"<p>hand</p>\n<!-- sync:nav -->{body}<!-- /sync:nav -->\n<p>end</p>\n")
    return root, book, paths


def renderer(path, region):
    return "NEW"


def test_sync_check_reports_drift_without_writing(tmp_path):
    root, book, paths = setup(tmp_path)
    before = {p: (root / p).read_text() for p in paths}
    res = sync_site(root, book, renderer, {}, check_only=True)
    assert res.changed == list(paths) and res.errors == []
    assert {p: (root / p).read_text() for p in paths} == before


def test_sync_writes_then_is_idempotent(tmp_path):
    root, book, paths = setup(tmp_path)
    first = sync_site(root, book, renderer, {"assets/data/x.js": "window.x=1;\n"}, check_only=False)
    assert sorted(first.changed) == sorted([*paths, "assets/data/x.js"])
    assert (root / "assets/data/x.js").read_text() == "window.x=1;\n"
    assert (root / paths[0]).read_text() == (
        "<p>hand</p>\n<!-- sync:nav -->NEW<!-- /sync:nav -->\n<p>end</p>\n")
    second = sync_site(root, book, renderer, {"assets/data/x.js": "window.x=1;\n"}, check_only=False)
    assert second.changed == [] and second.errors == []


def test_sync_check_flags_missing_generated_file(tmp_path):
    root, book, _ = setup(tmp_path, body="NEW")
    res = sync_site(root, book, renderer, {"assets/data/x.js": "a"}, check_only=True)
    assert res.changed == ["assets/data/x.js"]
    assert not (root / "assets/data/x.js").exists()


def test_sync_refuses_broken_markers(tmp_path):
    root, book, paths = setup(tmp_path)
    bad = "<!-- sync:nav -->x<!-- sync:other -->"
    (root / paths[0]).write_text(bad)
    res = sync_site(root, book, renderer, {}, check_only=False)
    assert (root / paths[0]).read_text() == bad
    assert res.errors[0].code == "sync-markers"
    assert res.errors[0].where == paths[0]
    assert "'nav'" in res.errors[0].message
    assert paths[0] not in res.changed


def test_render_error_leaves_file_untouched(tmp_path):
    root, book, paths = setup(tmp_path)
    before = (root / paths[0]).read_text()

    def r(path, region):
        if path == paths[0]:
            raise RenderError("fact-unknown", "no such fact")
        return "NEW"

    res = sync_site(root, book, r, {}, check_only=False)
    assert (root / paths[0]).read_text() == before
    assert [(e.code, e.message, e.where) for e in res.errors] == [("fact-unknown", "no such fact", paths[0])]
    if len(paths) > 1:
        assert paths[1] in res.changed


def test_missing_page_is_skipped(tmp_path):
    root = make_root(tmp_path)
    book = load_book(root)
    res = sync_site(root, book, renderer, {}, check_only=True)
    assert res.changed == [] and res.errors == []


def test_root_absolute_url_reported(tmp_path):
    root, book, paths = setup(tmp_path, body="NEW")
    (root / paths[0]).write_text('<a href="/x">x</a>')
    res = sync_site(root, book, renderer, {}, check_only=True)
    assert [(e.code, e.where) for e in res.errors] == [("root-absolute-url", paths[0])]


def test_undecodable_page_is_reported_not_raised(tmp_path):
    root, book, paths = setup(tmp_path)
    (root / paths[0]).write_bytes(b"<p>\xff\xfe</p>")
    res = sync_site(root, book, renderer, {}, check_only=False)
    assert (root / paths[0]).read_bytes() == b"<p>\xff\xfe</p>"
    assert [(e.code, e.where) for e in res.errors] == [("sync-encoding", paths[0])]
    assert paths[0] not in res.changed
