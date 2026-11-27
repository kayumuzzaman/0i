import json

import pytest

from bookkit.cli import main
from bookkit.model import BookError, load_book
from bookkit.search import render_search_data
from conftest import make_root, with_pages


def fixture_root(tmp_path, status="draft"):
    def mutate(book):
        book["chapters"][0]["status"] = status
    return with_pages(make_root(tmp_path, mutate))


def entries(root):
    script = render_search_data(root, load_book(root))
    return json.loads(script.removeprefix("window.SEARCH_DATA = ").removesuffix(";\n"))["entries"]


def page(root, body):
    (root / "chapters/01-a.html").write_text(body, encoding="utf-8")


def test_authored_sections_get_real_anchors_and_ignore_chrome(tmp_path):
    root = fixture_root(tmp_path)
    page(root, '<nav>Navigation</nav><main><h1>Sampling</h1><p>Introduction</p>'
               '<section id="softmax"><h2>Stable softmax</h2><p>Subtract the maximum logit.</p></section>'
               '<h2 id="budget">Budget</h2><p>Reserve output tokens.</p></main>')
    found = [entry for entry in entries(root) if entry["url"].startswith("chapters/01-a.html")]
    assert [entry["url"] for entry in found] == ["chapters/01-a.html", "chapters/01-a.html#softmax", "chapters/01-a.html#budget"]
    assert found[1]["section"] == "Stable softmax"
    assert found[1]["text"] == "Subtract the maximum logit."
    assert "Navigation" not in json.dumps(found)


def test_stub_keeps_only_title_not_placeholder_body(tmp_path):
    root = fixture_root(tmp_path, status="stub")
    page(root, '<main><h1>Planned chapter</h1><p>This placeholder is not teaching material.</p></main>')
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html")
    assert found["title"] == "Planned chapter"
    assert found["status"] == "stub"
    assert found["text"] == found["excerpt"] == ""


def test_generated_regions_are_not_indexed(tmp_path):
    root = fixture_root(tmp_path)
    page(root, '<main><h1>A</h1><p>Before <!-- sync:fact id="anything" -->STALE<!-- /sync:fact --> after.</p>'
               '<!-- sync:status-banner -->Placeholder<!-- /sync:status-banner --></main>')
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html")
    assert found["text"] == "Before after."


def test_a_section_that_is_only_a_fact_keeps_the_facts_current_value(tmp_path):
    """A fact-only section must not index as empty: it is findable by its text.

    The value comes from the fact source, never from the page, so the index
    never carries a stale rendered value.
    """
    root = fixture_root(tmp_path)
    (root / "data/facts.json").write_text(json.dumps({
        "ch1-catalogue": {"value": "The catalogue lists Grok 4.6 with a 500K-token window.",
                          "unit": "dated catalogue", "source": "https://example.com/catalogue",
                          "checked": "2026-11-19"},
    }), encoding="utf-8")
    page(root, '<main><h1>A</h1>'
               '<section id="cloud"><h2>Cloud platforms</h2><p>Platform prose.</p>'
               '<aside><h3 id="catalogue">Verified detail · the catalogue</h3>'
               '<p><!-- sync:fact id="ch1-catalogue" -->STALE RENDERED VALUE<!-- /sync:fact --></p></aside>'
               '</section></main>')
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html#catalogue")
    assert found["text"] == "The catalogue lists Grok 4.6 with a 500K-token window."
    assert "Grok 4.6" in found["excerpt"]
    assert "STALE" not in found["text"]


def test_a_fact_does_not_replace_the_authored_text_of_its_section(tmp_path):
    root = fixture_root(tmp_path)
    (root / "data/facts.json").write_text(json.dumps({
        "ch1-note": {"value": "A fact about the thing.", "unit": "note",
                     "source": "https://example.com/note", "checked": "2026-11-19"},
    }), encoding="utf-8")
    page(root, '<main><h1>A</h1><section id="s"><h2 id="h">Heading</h2>'
               '<p>Authored prose.</p>'
               '<p><!-- sync:fact id="ch1-note" -->STALE<!-- /sync:fact --></p></section></main>')
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html#h")
    assert found["text"] == "Authored prose."
    assert "A fact about the thing." not in found["text"]


def test_ignores_noncontent_elements_and_hidden_text(tmp_path):
    root = fixture_root(tmp_path)
    page(root, '<main><h1>A</h1><script>badScript</script><style>badStyle</style>'
               '<nav>badNav</nav><p hidden>badHidden</p><p aria-hidden="true">badAria</p>'
               '<form>badForm</form><p>Visible <strong>teaching</strong> text.</p></main>')
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html")
    assert found["text"] == "Visible teaching text."


def test_unicode_and_html_entities_are_preserved_safely(tmp_path):
    root = fixture_root(tmp_path)
    page(root, '<main><h1>Cafe\u0301 &amp; Python</h1><p>&lt;/script&gt; 中文 \u2028 text</p></main>')
    script = render_search_data(root, load_book(root))
    assert "</script>" not in script
    assert "\\u003c/script\\u003e" in script
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html")
    assert found["title"] == "Café & Python"
    assert "中文" in found["text"]


def test_missing_page_is_not_invented(tmp_path):
    root = fixture_root(tmp_path)
    (root / "chapters/01-a.html").unlink()
    assert not any(entry["url"].startswith("chapters/01-a.html") for entry in entries(root))


def test_excerpt_is_bounded_but_full_text_is_searchable(tmp_path):
    root = fixture_root(tmp_path)
    page(root, '<main><h1>A</h1><p>' + "context " * 100 + "rare-search-term</p></main>")
    found = next(entry for entry in entries(root) if entry["url"] == "chapters/01-a.html")
    assert len(found["excerpt"]) <= 240
    assert "rare-search-term" in found["text"]


def test_invalid_utf8_is_a_structured_error(tmp_path):
    root = fixture_root(tmp_path)
    (root / "chapters/01-a.html").write_bytes(b"\xff")
    with pytest.raises(BookError) as exc:
        render_search_data(root, load_book(root))
    assert exc.value.problems[0].code == "sync-encoding"


def test_sync_is_idempotent_and_detects_search_content_changes(tmp_path, monkeypatch, capsys):
    root = fixture_root(tmp_path)
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["sync"]) == 0
    capsys.readouterr()
    assert main(["sync", "--check"]) == 0
    page(root, '<main><h1>New title</h1><p>New content</p></main>')
    assert main(["sync", "--check"]) == 1
    assert "DRIFT assets/data/search-data.js" in capsys.readouterr().out
    assert main(["sync"]) == 0
    assert main(["sync", "--check"]) == 0
