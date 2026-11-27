"""CLI-level behaviour of sync and check: status-driven regions, drift naming, validation first."""

import json
import shutil

import pytest

from bookkit.cli import main
from conftest import make_root, with_pages


@pytest.fixture
def synced(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["sync"]) == 0
    capsys.readouterr()
    return root


def _set_book(root, mutate):
    file = root / "data" / "book.json"
    data = json.loads(file.read_text())
    mutate(data)
    file.write_text(json.dumps(data))


def _snapshot(root):
    return {str(p): p.read_bytes() for p in root.rglob("*") if p.is_file()}


def test_flipping_stub_to_draft_removes_noindex_and_banner_on_sync(synced):
    page = synced / "chapters" / "01-a.html"
    assert "noindex" in page.read_text() and "stub-banner" in page.read_text()
    _set_book(synced, lambda d: d["chapters"][0].update(status="draft"))
    assert main(["sync"]) == 0
    html = page.read_text()
    assert "noindex" not in html and "stub-banner" not in html
    assert "<!-- sync:robots --><!-- /sync:robots -->" in html
    assert main(["sync", "--check"]) == 0


def test_sync_check_reports_status_flip_as_drift_naming_regions(synced, capsys):
    _set_book(synced, lambda d: d["chapters"][0].update(status="draft"))
    assert main(["sync", "--check"]) == 1
    line = next(x for x in capsys.readouterr().out.splitlines() if x.startswith("DRIFT chapters/01-a.html"))
    assert line.startswith("DRIFT chapters/01-a.html: ")
    regions = line.split(": ", 1)[1].split(", ")
    assert "robots" in regions and "status-banner" in regions


def test_a_stub_keeps_noindex_and_banner_across_syncs(synced):
    page = synced / "chapters" / "02-b.html"
    before = page.read_text()
    assert main(["sync"]) == 0
    assert page.read_text() == before
    assert '<meta name="robots" content="noindex">' in before and 'class="stub-banner"' in before


def test_drift_for_hand_edit_names_page_and_region(synced, capsys):
    page = synced / "chapters" / "01-a.html"
    page.write_text(page.read_text().replace("<footer", "<footer data-x='1'"))
    assert main(["sync", "--check"]) == 1
    assert "DRIFT chapters/01-a.html: footer\n" in capsys.readouterr().out


def test_drift_for_generated_file_prints_just_the_path(synced, capsys):
    (synced / "assets" / "data" / "book-data.js").write_text("old")
    assert main(["sync", "--check"]) == 1
    assert "DRIFT assets/data/book-data.js\n" in capsys.readouterr().out


def test_sync_prints_render_errors(synced, capsys):
    page = synced / "chapters" / "01-a.html"
    page.write_text(page.read_text().replace("<h1>", '<!-- sync:fact id="nope" -->x<!-- /sync:fact --><h1>'))
    assert main(["sync"]) == 1
    assert "ERROR [fact-unknown]" in capsys.readouterr().err


def test_unknown_id_in_a_path_is_a_named_error_and_nothing_is_written(synced, capsys):
    _set_book(synced, lambda d: d["chapters"][0].update(status="draft"))
    _set_book(synced, lambda d: d["paths"][0]["items"].append("c99"))
    before = _snapshot(synced)
    assert main(["sync"]) == 1
    err = capsys.readouterr().err
    assert "c99" in err and "ERROR [" in err and "Traceback" not in err
    assert _snapshot(synced) == before


@pytest.mark.parametrize("entry", [
    {"label": "L", "roadmap": "ai-engineer", "chapters": ["c1"], "depth": "deep"},
    {"id": "x:1", "roadmap": "ai-engineer", "chapters": ["c1"], "depth": "deep"},
    {"id": "x:1", "label": "L", "chapters": ["c1"], "depth": "deep"},
    {"id": "x:1", "label": "L", "roadmap": "ai-engineer", "depth": "deep"},
    {"id": "x:1", "label": "L", "roadmap": "ai-engineer", "chapters": "c1", "depth": "deep"},
    {"id": "x:1", "label": "L", "roadmap": "ai-engineer", "chapters": ["c1"], "depth": "huge"},
    {"id": "x:1", "label": "L", "roadmap": "ai-engineer", "chapters": ["c1"]},
    "not-an-object",
])
def test_malformed_roadmap_entry_is_a_problem_in_check_and_sync(synced, capsys, entry):
    (synced / "data" / "roadmap.json").write_text(json.dumps({"topics": [entry]}))
    before = _snapshot(synced)
    for argv in (["check"], ["sync"]):
        assert main(argv) == 1
        err = capsys.readouterr().err
        assert "ERROR [roadmap-entry]" in err and "Traceback" not in err
    assert _snapshot(synced) == before


@pytest.mark.parametrize("victim", ["facts.json", "roadmap.json", "roadmaps"])
def test_missing_required_data_is_an_error_in_check_and_sync(synced, capsys, victim):
    target = synced / "data" / victim
    shutil.rmtree(target) if target.is_dir() else target.unlink()
    for argv in (["check"], ["sync"], ["sync", "--check"]):
        assert main(argv) == 1
        assert "ERROR [missing-file]" in capsys.readouterr().err


def test_stubs_reports_unreadable_template_as_problem(tmp_path, monkeypatch, capsys):
    from bookkit import stubs

    monkeypatch.setattr(stubs, "TEMPLATE_FILE", tmp_path / "no-such-template.html")
    monkeypatch.setenv("BOOK_ROOT", str(make_root(tmp_path / "root")))
    assert main(["stubs"]) == 1
    err = capsys.readouterr().err
    assert "ERROR [" in err and "Traceback" not in err


def test_stubs_reports_unwritable_folder_as_problem(tmp_path, monkeypatch, capsys):
    root = make_root(tmp_path)
    (root / "chapters").write_text("a file where a folder should be")
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["stubs"]) == 1
    assert "ERROR [" in capsys.readouterr().err


def test_fetch_roadmaps_prints_failures_as_problems_on_stderr(tmp_path, monkeypatch, capsys):
    from bookkit import cli

    def boom(slug):
        raise OSError("offline")

    monkeypatch.setattr(cli, "fetch_roadmap", boom)
    monkeypatch.setenv("BOOK_ROOT", str(tmp_path))
    assert main(["fetch-roadmaps"]) == 1
    captured = capsys.readouterr()
    assert "ERROR [fetch-failed] " in captured.err and "offline" in captured.err
    assert "fetch failed" not in captured.out


def test_fetch_roadmaps_write_failure_is_a_problem(tmp_path, monkeypatch, capsys):
    from bookkit import cli

    (tmp_path / "data").write_text("a file where a folder should be")
    monkeypatch.setattr(cli, "fetch_roadmap", lambda slug: {"nodes": []})
    monkeypatch.setenv("BOOK_ROOT", str(tmp_path))
    assert main(["fetch-roadmaps"]) == 1
    err = capsys.readouterr().err
    assert "ERROR [" in err and "Traceback" not in err
