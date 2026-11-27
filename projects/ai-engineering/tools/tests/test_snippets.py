from html import unescape
import json
from pathlib import Path
import re

import pytest

from bookkit.cli import main
from bookkit.regions import Region, RenderError, replace_regions
from bookkit.render import render_region
from bookkit.snippets import render_snippet, select_region, validate_snippet_markers
from conftest import make_root, with_pages


def snippet(name="code", **attrs):
    return Region(name, attrs, 0, 0, "stale")


def code_text(html):
    body = re.search(r"<code[^>]*>(.*?)</code>", html, re.S).group(1)
    return unescape(re.sub(r"<[^>]*>", "", body))


@pytest.mark.parametrize("lang,src", [("py", "print('<&>')\n"), ("ts", 'const x = "<&>";\n'),
                                      ("text", "<&>\n"), ("py", "x = 3"), ("py", ""),
                                      ("py", "\n\nx = 3\n\n")])
def test_highlight_preserves_source_and_escapes(tmp_path, lang, src):
    (tmp_path / "source").write_text(src)
    region = snippet(src="source", lang=lang)
    rendered = render_snippet(tmp_path, region)
    assert rendered == render_snippet(tmp_path, region)
    assert code_text(rendered) == src
    assert "<&>" not in rendered
    if lang != "text":
        assert f'data-lang-only="{lang}"' in rendered
        if src.strip():
            assert '<span class="tok-' in rendered
    else:
        assert "data-lang-only" not in rendered


def test_output_is_only_read_never_executed(tmp_path):
    text = "raise RuntimeError('do not execute')\n<script>&\"'\n<!-- sync:fact -->"
    (tmp_path / "capture.py").write_text(text)
    rendered = render_snippet(tmp_path, snippet("output", src="capture.py", lang="py"))
    assert code_text(rendered) == text
    assert "<script>" not in rendered and "<!-- sync:" not in rendered
    assert "<span" not in rendered


def test_named_region_and_renderer_root_are_explicit(tmp_path, monkeypatch):
    (tmp_path / "snippet.py").write_bytes(b"outside\r\n# region show\r\nprint('yes')\r\n# endregion show\r\n")
    region = snippet(src="snippet.py", lang="py", region="show")
    monkeypatch.chdir(tmp_path.parent)
    result = render_region(None, {}, {}, "chapters/05.html", region, root=tmp_path)
    assert code_text(result) == "print('yes')\n"
    with pytest.raises(RenderError, match="explicit repository root"):
        render_region(None, {}, {}, "index.html", region)


@pytest.mark.parametrize("text", [
    "#region a\nx\n#endregion a\n#region a\ny\n#endregion a\n",
    "#region a\n#region b\nx\n#endregion b\n#endregion a\n",
    "#region a\nx\n#endregion b\n", "#region a\nx\n", "#endregion a\n",
    "#region !\nx\n#endregion !\n", "no markers\n",
])
def test_bad_selections_fail(text):
    with pytest.raises(RenderError) as exc:
        select_region(text, "a", "source")
    assert exc.value.code == "snippet-region"


def test_typescript_region_is_stable_after_prepending_lines():
    source = "// #region a\nconst x = 1;\n// #endregion a\n"
    assert select_region(source, "a", "x.ts") == select_region("// intro\n" + source, "a", "x.ts")


@pytest.mark.parametrize("attrs", [
    {}, {"src": "a"}, {"src": "a", "lang": "ruby"}, {"src": "a", "lang": "py", "lines": "1-3"},
    {"src": "a", "lang": "py", "region": ""}, {"src": "a", "lang": "py", "region": "a b"},
])
def test_bad_attributes_are_render_errors(tmp_path, attrs):
    with pytest.raises(RenderError) as exc:
        render_snippet(tmp_path, snippet(**attrs))
    assert exc.value.code == "snippet-attrs"


def test_output_rejects_selection(tmp_path):
    with pytest.raises(RenderError) as exc:
        render_snippet(tmp_path, snippet("output", src="a", lang="text", region="a"))
    assert exc.value.code == "snippet-attrs"


@pytest.mark.parametrize("src", ["", "/etc/passwd", "../secret", "a/../../secret", "./a", "a//b",
                                  "C:/secret", "a\\b", "a\x00b"])
def test_paths_are_repo_relative_without_traversal(tmp_path, src):
    with pytest.raises(RenderError) as exc:
        render_snippet(tmp_path, snippet(src=src, lang="py"))
    assert exc.value.code == "snippet-path"


def test_missing_invalid_utf8_directory_and_symlink_escape(tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    (tmp_path / "outside").write_text("secret")
    (root / "escape").symlink_to(tmp_path / "outside")
    (root / "directory").mkdir()
    (root / "bad").write_bytes(b"\xff")
    (root / "cycle").symlink_to(root / "cycle")
    (root / "outside-dir").symlink_to(tmp_path, target_is_directory=True)
    for src in ["escape", "directory", "bad", "missing", "cycle", "outside-dir/outside"]:
        with pytest.raises(RenderError):
            render_snippet(root, snippet(src=src, lang="text"))
    (root / "good").write_text("inside")
    (root / "alias").symlink_to(root / "good")
    assert code_text(render_snippet(root, snippet(src="alias", lang="text"))) == "inside"


@pytest.mark.parametrize("marker", [
    "<!-- sync:code src='a' lang=\"py\" -->",
    '<!-- sync:code src="a" src="b" lang="py" -->',
    '<!-- sync:code src="a" lang="py"',
    '<!-- sync:output src="a" lang="py" strange -->',
    '<!--sync:code src="a" lang="py" -->',
])
def test_raw_marker_preflight_catches_malformed_attrs(marker):
    with pytest.raises(RenderError) as exc:
        validate_snippet_markers(marker + "old<!-- /sync:code -->", "page.html")
    assert exc.value.code == "snippet-attrs"


def test_nested_sync_regions_are_errors():
    with pytest.raises(RenderError, match="never nest"):
        validate_snippet_markers('<!-- sync:code src="a" lang="py" -->'
                                '<!-- sync:output src="b" lang="py" -->'
                                '<!-- /sync:output --><!-- /sync:code -->', "page")


def test_sync_is_idempotent_and_responds_to_source_changes(tmp_path):
    (tmp_path / "a.py").write_text("x = 1\n")
    html = 'before<!-- sync:code src="a.py" lang="py" -->stale<!-- /sync:code -->after'
    validate_snippet_markers(html, "page")
    render = lambda r: render_snippet(tmp_path, r)
    first = replace_regions(html, "page", render)
    assert replace_regions(first, "page", render) == first
    (tmp_path / "a.py").write_text("x = 2\n")
    assert replace_regions(first, "page", render) != first
    assert first.startswith("before<!--") and first.endswith("-->after")


def test_cli_sync_renders_snippets_and_rejects_malformed_markers(tmp_path, monkeypatch, capsys):
    root = with_pages(make_root(tmp_path))
    monkeypatch.setenv("BOOK_ROOT", str(root))
    (root / "code").mkdir()
    (root / "code" / "a.py").write_text("x = 1\n")
    page = root / "chapters" / "01-a.html"
    page.write_text(page.read_text().replace(
        "</main>", '<!-- sync:code src="code/a.py" lang="py" -->stale<!-- /sync:code --></main>'))
    assert main(["sync"]) == 0
    assert code_text(page.read_text()) == "x = 1\n"
    assert main(["sync", "--check"]) == 0
    # Both markers malformed: the generic parser would silently skip the stale block.
    page.write_text(page.read_text()
                    .replace('<!-- sync:code src="code/a.py" lang="py" -->',
                             '<!--sync:code src="code/a.py" lang="py" -->')
                    .replace("<!-- /sync:code -->", "<!--/sync:code-->"))
    capsys.readouterr()
    assert main(["sync", "--check"]) == 1
    assert "snippet-attrs" in capsys.readouterr().err


def test_syntax_uses_tok_classes_with_no_inline_colours(tmp_path):
    # Replaces the old one-dark palette pin: colours now come from --syn-* in
    # W1-D's tokens.css, so the renderer must emit semantic classes only.
    (tmp_path / "source.ts").write_text(
        "// a comment\nconst n: number = 42; const s = \"hi\";\nfunction f(x: string) { return x; }\n")
    (tmp_path / "source.py").write_text(
        "# a comment\ndef f(x: int) -> str:\n    return f\"{x} {42}\"\n")
    classes = set()
    for src in ("source.ts", "source.py"):
        rendered = render_snippet(tmp_path, snippet(src=src, lang="ts" if src.endswith(".ts") else "py"))
        assert 'style="' not in rendered
        classes.update(re.findall(r'class="(tok-[a-z])"', rendered))
    assert {"tok-c", "tok-k", "tok-v", "tok-n", "tok-s", "tok-f", "tok-o", "tok-p"} <= classes


def test_syntax_tok_classes_are_theme_colours_not_pygments_short_names(tmp_path):
    from bookkit.snippets import _tok_class
    from pygments.token import Comment, Keyword, Name, Number, Operator, Punctuation, String

    assert _tok_class(Comment) == "tok-c"
    assert _tok_class(Keyword) == "tok-k"
    assert _tok_class(String) == "tok-s"
    assert _tok_class(Number) == "tok-n"
    assert _tok_class(Name.Function) == "tok-f"
    assert _tok_class(Name.Class) == "tok-t"
    assert _tok_class(Name) == "tok-v"
    assert _tok_class(Operator) == "tok-o"
    assert _tok_class(Punctuation) == "tok-p"


def _render_page(root: Path, html: str) -> str:
    validate_snippet_markers(html, "page.html")
    return replace_regions(html, "page.html", lambda r: render_snippet(root, r))


def test_language_pair_is_one_wrapper_with_stable_unique_ids(tmp_path):
    (tmp_path / "a.ts").write_text("const x = 1;\n")
    (tmp_path / "a.py").write_text("x = 1\n")
    html = ('<!-- sync:code src="a.ts" lang="ts" -->stale<!-- /sync:code -->\n'
            '<!-- sync:code src="a.py" lang="py" -->stale<!-- /sync:code -->')
    first = _render_page(tmp_path, html)
    assert first == _render_page(tmp_path, first)  # sync stays idempotent
    assert first.count('<div class="zi-code" data-code-group>') == 1
    for lang, label in (("ts", "TypeScript"), ("py", "Python")):
        assert f'<div class="lang-label nojs-label" data-lang-only="{lang}">{label}</div>' in first
        assert f'id="a-{lang}" role="tabpanel" aria-labelledby="a-{lang}-tab"' in first
        assert f'id="a-{lang}-tab" aria-controls="a-{lang}"' in first
        assert f'<code class="language-{"typescript" if lang == "ts" else "python"}">' in first
    assert 'class="zi-code-tabs" role="tablist" aria-label="Code language" hidden' in first
    assert '<button type="button" class="zi-code-copy" data-code-copy>Copy</button>' in first
    ids = re.findall(r'\sid="([^"]+)"', first)
    assert len(ids) == len(set(ids)), ids


def test_single_language_block_has_no_tabs(tmp_path):
    (tmp_path / "x.txt").write_text("plain\n")
    rendered = render_snippet(tmp_path, snippet("output", src="x.txt", lang="text"))
    assert '<div class="zi-code" data-code-group>' in rendered
    assert "zi-code-tabs" not in rendered
    assert "lang-label" not in rendered
    assert code_text(rendered) == "plain\n"


@pytest.mark.parametrize("name,lang,label", [("code", "ts", "TypeScript"), ("code", "py", "Python"),
                                             ("output", "ts", "TypeScript output"),
                                             ("output", "py", "Python output")])
def test_language_panels_carry_a_visible_label(tmp_path, name, lang, label):
    (tmp_path / "source").write_text("x\n")
    rendered = render_snippet(tmp_path, snippet(name, src="source", lang=lang))
    assert f'<div class="lang-label nojs-label" data-lang-only="{lang}">{label}</div><pre class="{name}"' in rendered
    assert label not in code_text(rendered)


# ---------------------------------------------------------------------------
# NAV4 C1: the inventory parser (tools/snippets.py).  These tests use small
# inline HTML samples; they do not depend on the book's real pages.
# ---------------------------------------------------------------------------

import snippets as inventory_parser  # noqa: E402  (kept beside the parser tests)


SAMPLE_PAGE = """<!doctype html><html><body>
<section id="setup"><h2 id="install-title">Install</h2>
<pre data-lang-only="ts"><code class="language-typescript">import { x } from "y";</code></pre>
</section>
<section id="run">
<!-- sync:code src="code/ts/example.ts" lang="ts" --><pre class="code" data-lang-only="ts" data-src="code/ts/example.ts"><code class="language-typescript">const n = 1;</code></pre><!-- /sync:code -->
<!-- sync:output src="code/ts/example.txt" lang="ts" --><pre class="output" data-lang-only="ts" data-src="code/ts/example.txt"><code class="language-typescript">ok 1</code></pre><!-- /sync:output -->
<pre><code>pnpm ex 02.1</code></pre>
</section>
</body></html>"""


def test_inventory_parser_counts_every_pre_with_ordinals_and_headings():
    blocks = inventory_parser.parse_html(SAMPLE_PAGE, "chapters/02-demo.html")
    assert [b.ordinal for b in blocks] == [1, 2, 3, 4]
    assert [b.heading_id for b in blocks] == [
        "install-title", "run", "run", "run"
    ]
    assert [b.page for b in blocks] == ["chapters/02-demo.html"] * 4
    assert blocks[0].first_line == 'import { x } from "y";'
    assert blocks[0].line_count == 1


def test_inventory_parser_detects_sync_regions_and_files():
    blocks = inventory_parser.parse_html(SAMPLE_PAGE, "p.html")
    assert [(b.sync_kind, b.sync_src) for b in blocks] == [
        ("", ""), ("code", "code/ts/example.ts"),
        ("output", "code/ts/example.txt"), ("", ""),
    ]
    assert [b.synced for b in blocks] == [False, True, True, False]
    assert blocks[2].kind == "output"


def test_inventory_parser_uses_marker_src_when_pre_has_no_data_src():
    html = ('<!-- sync:code src="code/py/a.py" lang="py" --><pre class="code">'
            '<code class="language-python">x = 1</code></pre><!-- /sync:code -->')
    block = inventory_parser.parse_html(html, "p.html")[0]
    assert block.synced and block.sync_kind == "code"
    assert block.sync_src == "code/py/a.py"


@pytest.mark.parametrize("html,expected", [
    ('<pre data-lang-only="ts"><code class="language-typescript">const x = 1;</code></pre>', ("ts", "ts")),
    ('<pre data-lang-only="py"><code class="language-python">x = 1</code></pre>', ("py", "py")),
    ('<pre><code>pnpm ex 02.1</code></pre>', ("both", "shell")),
    ('<pre><code>plain words, no code</code></pre>', ("both", "prose-diagram")),
])
def test_inventory_parser_languages_and_kinds(html, expected):
    block = inventory_parser.parse_html(html, "p.html")[0]
    assert (block.language, block.kind) == expected


@pytest.mark.parametrize("text,config", [
    ('{"a": 1}', "json"),
    ('[tool.uv.sources]\nfoo = "bar"', "toml"),
    ('KESTREL_ENV=local', "env"),
    ('FROM node:24\nRUN echo hi', "dockerfile"),
    ('SELECT id, title\nFROM tickets', "sql"),
    ('name: demo\non: push', "yaml"),
])
def test_inventory_parser_config_kinds(text, config):
    assert inventory_parser.looks_like_config(text) == config


def test_inventory_parser_prose_and_pseudo_kinds():
    blocks = inventory_parser.parse_html(
        '<pre><code>Peak RPS = (Users * Factor) / 3600</code></pre>'
        '<pre><code>for each item in items:\n    handle(item)</code></pre>',
        "p.html",
    )
    assert [b.kind for b in blocks] == ["prose-diagram", "pseudo"]


def test_inventory_parser_runnable_versus_fragment():
    assert inventory_parser.looks_runnable('import math\nx = math.sqrt(4)')
    assert inventory_parser.looks_runnable('export function f() { return 1; }')
    assert inventory_parser.looks_runnable('pnpm ex 02.1')
    assert not inventory_parser.looks_runnable('# just a comment\n// and another')
    assert not inventory_parser.looks_runnable('handle("POST", {...})  // ...')
    assert not inventory_parser.looks_runnable('')


def test_inventory_parser_area_of_pages():
    assert inventory_parser.area_of("chapters/07-calling-models.html") == "chapters 01-09"
    assert inventory_parser.area_of("chapters/38-lore.html") == "chapters 38-43"
    assert inventory_parser.area_of("capstone.html") == "capstone"
    assert inventory_parser.area_of("projects/a-chatbot.html") == "projects"
    assert inventory_parser.area_of("appendix/d-primers.html") == "appendix"
    assert inventory_parser.area_of("parts/05-agents.html") == "parts"
    assert inventory_parser.area_of("index.html") == "index"


def test_inventory_parser_count_stability_and_written_files(tmp_path):
    root = tmp_path / "book"
    (root / "chapters").mkdir(parents=True)
    (root / "chapters" / "01-a.html").write_text(SAMPLE_PAGE, encoding="utf-8")
    (root / "index.html").write_text(
        '<section id="top"><h2 id="h">H</h2><pre><code>uv run ex 01.1</code></pre></section>',
        encoding="utf-8",
    )
    expected = 0
    for path in root.rglob("*.html"):
        expected += len(re.findall(r"<pre\b", path.read_text(encoding="utf-8")))

    blocks = inventory_parser.collect(root)
    assert len(blocks) == expected == 5
    first = inventory_parser.build_inventory(root)
    assert first == inventory_parser.build_inventory(root)  # deterministic
    assert first["summary"]["total_blocks"] == 5
    assert first["summary"]["by_kind"]["shell"] == 2
    assert inventory_parser.parse_html(SAMPLE_PAGE, "p.html")[0].area == "other"

    out = inventory_parser.write_inventory(root)
    assert out["summary"]["total_blocks"] == 5
    assert (root / "docs" / "code-check" / "inventory.md").exists()
    payload = json.loads((root / "docs" / "code-check" / "inventory.json").read_text())
    assert len(payload["blocks"]) == 5
    assert inventory_parser.main(["--root", str(root), "--check"]) == 0


def test_inventory_parser_real_pages_are_all_counted():
    """Every <pre> in a source page must appear in the inventory.

    No fixed total is asserted here: other agents may legitimately add or
    remove blocks while making them runnable.  What must never happen is a
    block being silently dropped by the parser.
    """
    expected = 0
    for _page, path in inventory_parser.source_pages(inventory_parser.BOOK_ROOT):
        expected += len(re.findall(r"<pre\b", path.read_text(encoding="utf-8")))
    assert len(inventory_parser.collect(inventory_parser.BOOK_ROOT)) == expected
