import json
import posixpath
import re
import shutil
from pathlib import Path

import pytest

from bookkit.cli import main
from bookkit.facts import load_facts
from bookkit.model import load_book
from bookkit.regions import Region, RenderError
from bookkit.render import _roman, _stub, render_book_data, render_region, topic_anchor
from bookkit.roadmaps import load_roadmap
from htmlq import parse

C5 = "chapters/05-sampling-and-the-context-window.html"


@pytest.fixture(scope="module")
def ctx():
    from conftest import REPO
    return load_book(REPO), load_roadmap(REPO), load_facts(REPO)


def render(ctx, page, name, **attrs):
    book, roadmap, facts = ctx
    return render_region(book, roadmap, facts, page, Region(name, attrs, 0, 0, ""))


def _page_samples(ctx) -> list[str]:
    """One page of every AI page type, as the 0i fix requires."""
    samples = ["index.html", "about.html", "run-the-code.html", "map.html", "capstone.html"]
    for folder in ("chapters", "parts", "projects", "appendix"):
        samples.append(next(p for p in ctx[0].page_paths() if p.startswith(folder + "/")))
    return samples


def test_zero_i_link_resolves_to_site_home_from_every_page_type(ctx):
    """NAV3: brand href is {p}../, never this book's index.html."""
    for page in _page_samples(ctx):
        root = parse(render(ctx, page, "header"))
        brand = root.find_all("a", class_="zi-brand")[0]
        assert brand.attrs["href"].endswith("../"), page
        assert brand.attrs["aria-label"] == "0i — Zero Index, home"
        resolved = posixpath.normpath(posixpath.join(posixpath.dirname(page), brand.attrs["href"]))
        assert resolved == "..", f"{page}: 0i resolves to {resolved}, not the site home"


def test_page_heads_carry_the_bar_and_palette_hooks():
    """zi_heads.py is the head migration; keep its output under test."""
    import sys
    from conftest import REPO
    sys.path.insert(0, str(REPO / "tools"))
    from zi_heads import THEME_SNIPPET, update  # noqa: PLC0415 - a script, not a bookkit module

    for rel, expected in (("index.html", "../"),
                          ("chapters/05-sampling-and-the-context-window.html", "../../")):
        before = (REPO / rel).read_text(encoding="utf-8")
        after, _ = update(before)
        assert f'data-zi-book="ai-engineering"' in after
        assert f'data-zi-root="{expected}"' in after
        # R1: one theme snippet, before every stylesheet, no local writer.
        assert after.count(THEME_SNIPPET) == 1
        assert 'data-theme-url="1"' in after and 'data-theme-store="aieb"' in after
        assert 'data-theme-write' not in after
        assert after.index(THEME_SNIPPET) < after.index('<link rel="stylesheet"')
        assert "localStorage.getItem('aieb:v1')" in after  # legacy fallback only
        # S4: no render-blocking stylesheet; palette.js injects it on open.
        assert "shared/search/palette.css" not in after
        assert f'src="{expected}shared/search/palette.js"' in after
        # S9: the two 400-weight fonts are preloaded.
        for name in ("atkinson-hyperlegible-latin-400-normal.woff2",
                     "jetbrains-mono-latin-400-normal.woff2"):
            assert f'href="{expected}shared/fonts/{name}"' in after


def test_header_is_the_contract_bar(ctx):
    root = parse(render(ctx, C5, "header"))
    bar = root.find_all("header", class_="zi-bar")[0]
    # R3: the identical, unboxed bar in every book -- no legacy book classes.
    assert bar.classes() == ["zi-bar"] and "data-zi-bar" in bar.attrs
    assert not root.find_all("a", class_="zi-bar-codespaces")
    menu = root.find_all("button", class_="zi-bar-menu")[0]
    assert "zi-bar-menu" in menu.classes() and "data-zi-drawer-open" in menu.attrs
    assert menu.attrs["aria-controls"] == "zi-drawer" and menu.attrs["aria-expanded"] == "false"
    assert menu.attrs["aria-label"] == "Open menu"

    brand = root.find_all("a", class_="zi-brand")[0]
    assert brand.attrs["href"] == "../../"
    marks = brand.find_all("span", class_="zi-mark")
    assert [n.text() for n in marks] == ["0i"]
    sep = root.find_all("span", class_="zi-bar-sep")[0]
    assert sep.text() == "/" and sep.attrs["aria-hidden"] == "true"
    books = root.find_all("a", class_="zi-bar-book")
    assert len(books) == 1 and books[0].attrs["href"] == "../index.html"
    assert books[0].attrs["aria-label"] == "AI Engineering — home"
    assert books[0].text() == "AI Engineering" and books[0].classes() == ["zi-bar-book"]

    search = root.find_all("button", class_="zi-bar-search")[0]
    assert "data-zi-search" in search.attrs
    assert search.attrs["aria-haspopup"] == "dialog"
    assert search.attrs["aria-keyshortcuts"] == "Control+K Meta+K /"
    assert search.attrs["aria-label"] == "Search AI Engineering…"
    assert search.find_all("kbd", class_="zi-kbd")[0].text() == "Ctrl K"
    toggle = root.find_all("button", class_="theme-toggle")[0]
    assert toggle.classes() == ["zi-iconbtn", "theme-toggle"]
    assert "data-zi-theme-toggle" in toggle.attrs
    assert toggle.attrs["aria-label"] == "Switch to dark theme"
    assert toggle.attrs["aria-pressed"] == "false"
    # O7: both marked icons are emitted; zi.js chooses the target theme's icon.
    assert [n.attrs["data-zi-theme-icon"] for n in toggle.find_all("svg")] == ["moon", "sun"]


def test_header_has_no_switcher_or_site_nav(ctx):
    root = parse(render(ctx, C5, "header"))
    assert root.find_all("details", class_="zi-switch") == []
    assert "Projects" not in root.text()
    assert root.find_all("nav", class_="site-nav") == []
    assert root.find_all("button", data_set_lang="ts") == []
    assert root.find_all("button", data_set_lang="py") == []


def _booklinks_rows(root):
    """The exact CONTRACTS-2 §C component, wherever it is emitted."""
    nav = root.find_all("nav", class_="zi-booklinks")[0]
    label = nav.find_all("p", class_="zi-booklinks-label")[0]
    rows = nav.find_all("ul")[0].find_all("a")
    return nav, label, rows


def test_header_drawer_has_five_books_and_booklinks(ctx):
    root = parse(render(ctx, C5, "header"))
    drawer = root.find_all("nav", id="zi-drawer")[0]
    assert drawer.attrs["aria-label"] == "Site menu" and "hidden" in drawer.attrs
    labels = [p.text() for p in drawer.find_all("p", class_="zi-drawer-label")]
    assert labels == ["Five books"]
    book_links = [a for a in drawer.find_all("a") if "data-book" in a.attrs]
    assert [a.attrs["data-book"] for a in book_links] == [
        "ai-engineering", "system-design", "sql-and-nosql",
        "authentication-and-security", "url-to-pixels"]
    assert book_links[0].attrs["href"] == "../index.html"
    assert book_links[0].attrs.get("aria-current") == "page"
    assert [n.text() for n in book_links] == [
        "0iAI Engineering43 chapters · 8 projects", "0iSystem Design108 chapters",
        "0iSQL and NoSQL17 chapters", "0iBehind the Login40 chapters",
        "0iURL to Pixels24 stages",
    ]
    assert not any(word in drawer.text() for word in ("static book", "node book", "page ·"))
    assert drawer.find_all("p", class_="zi-drawer-note")[0].text() == (
        "0i always opens the site home. The book name opens this book's home.")

    # R6: the separator sits between the five books and the heading row.
    books_list = drawer.find_all("ul", class_="zi-drawer-books")[0]
    sep = drawer.find_all("hr", class_="zi-menu-sep")[0]
    head = drawer.find_all("div", class_="zi-side-head")[0]
    assert sep.attrs["aria-hidden"] == "true"
    assert list(drawer.children).index(sep) > list(drawer.children).index(books_list)
    assert list(drawer.children).index(sep) < list(drawer.children).index(head)
    assert head.find_all("span", class_="zi-side-mark")[0].text() == "0i"
    assert head.find_all("b", class_="zi-side-name")[0].text() == "AI Engineering"
    assert head.find_all("span", class_="zi-side-count")[0].text() == "43 chapters"

    nav, label, rows = _booklinks_rows(drawer)
    assert nav.attrs["aria-label"] == "This book" and label.text() == "This book"
    assert [a.text() for a in rows] == [
        "Overview", "Contents", "How to read this book", "Run the code",
        "Glossary", "Map", "Capstone", "Open in Codespaces"]
    assert [a.attrs["href"] for a in rows] == [
        "../index.html", "../index.html#contents", "../about.html",
        "../run-the-code.html", "../appendix/b-glossary.html", "../map.html",
        "../capstone.html",
        "https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json"]
    keys = [n.attrs["data-ico"] for n in nav.find_all("span", class_="zi-booklinks-ico")]
    assert keys == ["overview", "contents", "howto", "run", "glossary", "map", "capstone", "codespaces"]
    caps = rows[-1]
    assert caps.attrs["aria-label"] == caps.attrs["title"] == "Open in Codespaces"
    assert [a.text() for a in rows if a.attrs.get("aria-current") == "page"] == []
    assert not any(word in nav.text() for word in ("Paths", "Search page", "Switch theme"))

    # NAV5: the menu is the one contents tree, and only the current part is open.
    toc = drawer.find_all("nav", class_="zi-side-toc")[0]
    parts = toc.find_all("details", class_="zi-side-part")
    assert len(parts) == len(ctx[0].parts) + 1
    assert "Part I · How LLMs work" in parts[1].find_all("summary")[0].text()
    assert [p.attrs["data-part"] for p in parts if "open" in p.attrs] == ["p1"]
    overview = toc.find_all("a", class_="zi-side-overview")[0]
    assert overview.text() == "Part overview"
    cur = [a for a in toc.find_all("a") if a.attrs.get("aria-current") == "page"]
    assert [a.text() for a in cur] == ["5 · Sampling and the context window"]
    assert drawer.find_all("p", class_="zi-side-pos")[0].text() == (
        f"You are on 5 / {len(ctx[0].chapters)}")
    # SHELL §2: no #top anchor any more; zi.js injects the floating button.
    assert "id" not in root.find_all("header", class_="zi-bar")[0].attrs

def test_drawer_contents_follow_the_current_part(ctx):
    def parts_for(page):
        return parse(render(ctx, page, "header")).find_all("nav", class_="zi-side-toc")[0].find_all(
            "details", class_="zi-side-part")

    home = parts_for("index.html")
    assert all("open" not in p.attrs for p in home)  # R1/D2: no part open on a home
    assert "Part 0 · Orientation" in home[0].find_all("summary")[0].text()
    assert [a.text() for a in home[0].find_all("ol")[0].find_all("a")] == [
        "Part overview", "1 · What an AI engineer does", "2 · Your workbench",
        "3 · Coding agents in depth"]
    assert home[0].find_all("ol")[0].find_all("a")[0].attrs["href"] == "parts/00-orientation.html"
    assert home[0].find_all("ol")[0].find_all("a")[0].classes() == ["zi-side-overview"]

    chapter = parts_for("chapters/04-inside-an-llm.html")
    assert [p.attrs["data-part"] for p in chapter if "open" in p.attrs] == ["p1"]
    toc = parse(render(ctx, "chapters/04-inside-an-llm.html", "header")).find_all(
        "nav", class_="zi-side-toc")[0]
    cur = [a for a in toc.find_all("a") if a.attrs.get("aria-current") == "page"]
    assert [a.text() for a in cur] == ["4 · Inside an LLM"]

    # Projects, part pages and appendices open their own part only.
    assert [p.attrs["data-part"] for p in parts_for("projects/a-chatbot.html") if "open" in p.attrs] == ["p2"]
    assert [p.attrs["data-part"] for p in parts_for("parts/03-prompts-and-context.html") if "open" in p.attrs] == ["p3"]
    # The glossary is a "This book" page: its menu starts fully collapsed (R1).
    assert [p.attrs["data-part"] for p in parts_for("appendix/b-glossary.html") if "open" in p.attrs] == []
    assert all("open" not in p.attrs for p in parts_for("map.html"))

def test_header_at_root_has_no_prefix_and_marks_current(ctx):
    root = parse(render(ctx, "run-the-code.html", "header"))
    brand = root.find_all("a", class_="zi-brand")[0]
    assert brand.attrs["href"] == "../"
    assert root.find_all("a", class_="zi-bar-book")[0].attrs["href"] == "index.html"
    drawer = root.find_all("nav", id="zi-drawer")[0]
    assert [a.attrs["href"] for a in drawer.find_all("a") if "data-book" in a.attrs] == [
        "index.html", "../system-design/index.html",
        "../sql-and-nosql/index.html", "../authentication-and-security/index.html",
        "../url-to-pixels/index.html"]


def test_chapter_heads_have_breadcrumb_position_and_chips(ctx):
    """SHELL §4: crumbs, title row with Listen, lede and factual chips."""
    from conftest import REPO
    paths = sorted((REPO / "chapters").glob("*.html"))
    assert len(paths) == len(ctx[0].chapters)
    for path in paths:
        text = path.read_text(encoding="utf-8")
        assert 'class="zi-chead"' in text and 'class="zi-crumbs"' in text, path
        assert '<div class="zi-title-row">' in text and 'class="zi-listen"' in text, path
        assert re.search(r'<p class="zi-chapter-pos">Chapter \d+ of 43</p>', text), path
        assert 'id="listen-status"' not in text, path
        assert " h total" not in text or 'title="' in text, path

def test_footer_brand_and_tagline(ctx):
    footer = parse(render(ctx, C5, "footer")).find_all("footer", class_="zi-foot")[0]
    assert "site-footer" not in footer.classes()
    assert [p.text() for p in footer.find_all("p", class_="zi-foot-brand")] == [
        f"0i / AI Engineering · {ctx[0].edition} edition"]
    assert [p.text() for p in footer.find_all("p", class_="zi-foot-tagline")] == [
        "Every claim cited, every version stamped."]
    facts = footer.find_all("p", class_="zi-foot-facts")[0]
    newest = max(fact.checked for fact in ctx[2].values())
    assert f"Facts last checked {newest:%B %Y}" in facts.text()
    assert "© Kayumuzzaman Robin" in facts.text()
    assert "Sources and acknowledgements" in facts.text()
    assert footer.find_all("nav") == [] and footer.find_all("a", class_="zi-totop") == []

def _drawer(ctx, page):
    """The menu is the only navigation panel; the sidebar region emits nothing."""
    assert render(ctx, page, "sidebar") == ""
    return parse(render(ctx, page, "header")).find_all("nav", id="zi-drawer")[0]


def test_menu_is_a_lesson_tree(ctx):
    """NAV5 R5: one menu, all parts, position on chapters only."""
    drawer = _drawer(ctx, C5)
    assert not parse(render(ctx, C5, "header")).find_all("aside", class_="zi-side")
    assert drawer.attrs["aria-label"] == "Site menu"

    head = drawer.find_all("div", class_="zi-side-head")[0]
    assert [n.text() for n in head.find_all("b", class_="zi-side-name")] == ["AI Engineering"]
    assert "43 chapters" in head.text()

    nav, label, rows = _booklinks_rows(drawer)
    assert nav.attrs["aria-label"] == "This book" and label.text() == "This book"
    assert [a.text() for a in rows] == [
        "Overview", "Contents", "How to read this book", "Run the code",
        "Glossary", "Map", "Capstone", "Open in Codespaces"]

    toc = drawer.find_all("nav", class_="zi-side-toc")[0]
    parts = toc.find_all("details", class_="zi-side-part")
    assert len(parts) == len(ctx[0].parts) + 1
    assert [p.attrs["data-part"] for p in parts if "open" in p.attrs] == ["p1"]
    assert "Part I · How LLMs work" in toc.text() and "Appendices" in toc.text()
    assert drawer.find_all("div", class_="tree-scroll") == []

    cur = [a for a in toc.find_all("a") if a.attrs.get("aria-current") == "page"]
    assert len(cur) == 1 and cur[0].text() == "5 · Sampling and the context window"
    assert drawer.find_all("input") == []

    pos = drawer.find_all("p", class_="zi-side-pos")[0]
    assert pos.text() == f"You are on 5 / {len(ctx[0].chapters)}"


def test_this_book_link_is_current_only_on_its_own_page(ctx):
    def current(page):
        nav = _booklinks_rows(_drawer(ctx, page))[0]
        return [a.text() for a in nav.find_all("a") if a.attrs.get("aria-current") == "page"]

    assert current(C5) == []
    assert current("run-the-code.html") == ["Run the code"]
    assert current("index.html") == ["Overview"]
    assert current("map.html") == ["Map"]
    assert current("capstone.html") == ["Capstone"]
    assert current("appendix/b-glossary.html") == ["Glossary"]

    home = _drawer(ctx, "index.html")
    assert home.find_all("p", class_="zi-side-pos") == []


def test_menu_marks_current_page(ctx):
    drawer = _drawer(ctx, C5)
    toc = drawer.find_all("nav", class_="zi-side-toc")[0]
    cur = [a for a in toc.find_all("a") if a.attrs.get("aria-current") == "page"]
    assert len(cur) == 1 and cur[0].attrs["href"] == "../" + C5


def test_menu_stub_label(ctx):
    book = ctx[0]
    stub = next((c for c in book.chapters if c.status == "stub"), None)
    dummy = None
    if stub is None:
        from bookkit.model import Item
        dummy = Item("c99", "chapter", "Dummy", "dummy", "chapters/dummy.html", "M99", "stub", (), 1.0, None, None, 99)
        res = _stub(dummy)
        assert "(coming in M99)" in res
    else:
        root = _drawer(ctx, stub.path)
        link = next(a for a in root.find_all("a") if a.attrs["href"].endswith(stub.path))
        sr = [n for n in link.parent.find_all("span") if "sr-only" in n.classes()]
        assert [n.text() for n in sr] == [f"(coming in {stub.milestone})"]


def test_menu_covers_parts_projects_appendices(ctx):
    drawer = _drawer(ctx, "index.html")
    toc = drawer.find_all("nav", class_="zi-side-toc")[0]
    hrefs = {a.attrs["href"] for a in toc.find_all("a")}
    book = ctx[0]
    # Part rows keep their collapsible summary and now link to the part page.
    for part in book.parts:
        assert f"Part {_roman(part.number)} · {part.title}" in toc.text(), part.path
        assert part.path in hrefs, part.path
    for it in (*book.chapters, *book.projects, *book.appendices):
        assert it.path in hrefs, it.path

def test_home_map_is_one_compact_link_per_part(ctx):
    """D2: every part links to its card in Browse by topic, nothing else."""
    root = parse(render(ctx, "index.html", "home-map"))
    cards = root.find_all("a", class_="partmap")
    assert len(cards) == len(ctx[0].parts)
    assert [a.attrs["href"] for a in cards] == [f"#part-{p.id}" for p in ctx[0].parts]
    assert cards[0].find_all("span", class_="part-count")


def test_home_toc_has_every_chapter_project_and_appendix(ctx):
    from conftest import REPO
    book, roadmap, facts = ctx
    root = parse(render_region(book, roadmap, facts, "index.html",
                               Region("home-toc", {}, 0, 0, ""), root=REPO))
    sections = root.find_all("section", class_="part")
    assert len(sections) == len(ctx[0].parts) + 1
    assert sections[0].attrs["id"] == "part-p0"
    assert sections[-1].attrs["id"] == "part-appendices"
    rows = root.find_all("ol", class_="chapters")[0]
    chapter = rows.find_all("li", data_slug="c1")[0]
    assert chapter.find_all("a")[0].attrs["href"] == "chapters/01-what-an-ai-engineer-does.html"
    assert chapter.find_all("span", class_="sum")[0].text() == (
        "Learn what the job is, where it sits next to the other roles, and the map of terms and layers the rest of the book hangs on.")
    assert chapter.find_all("span", class_="state")[0].text() == "2.5 h"
    assert any(li.attrs.get("data-slug") == "pA" for li in root.find_all("li"))
    assert len(sections[-1].find_all("li")) == len(ctx[0].appendices)
    # REVIEW-3 flag 7: appendix letters survive into the row labels.
    letters = [li.find_all("span", class_="num")[0].text()
               for li in sections[-1].find_all("li")]
    assert letters == [f"Appendix {a.letter}" for a in ctx[0].appendices]
    assert letters[0] == "Appendix A" and letters[-1] == "Appendix H"


def test_home_stats_and_status_come_from_the_data(ctx):
    import json
    from conftest import REPO
    book = ctx[0]
    data = json.loads((REPO / "data/book.json").read_text(encoding="utf-8"))
    reading = sum(c["hours"]["reading"] for c in data["chapters"])
    hands_on = sum(c["hours"]["handsOn"] for c in data["chapters"])
    assert reading == 78.5 and hands_on == 213.0
    stats = parse(render(ctx, "index.html", "home-stats"))
    assert stats.find_all("p", class_="statline")[0].text() == (
        f"{len(book.chapters)} chapters/{len(book.parts)} parts/"
        f"{reading:g}h of reading")
    assert len(stats.find_all("a", class_="dchip")) == len(ctx[0].parts)
    status = parse(render(ctx, "index.html", "home-status"))
    assert status.find_all("p", class_="status")[0].text() == (
        f"All {len(book.chapters)} chapters are published, about {reading:g} hours "
        f"of reading and {hands_on:g} hours hands-on.")


def test_roadmap_grid_moved_to_map_with_topic_chips(ctx):
    root = parse(render(ctx, "map.html", "roadmap-grid"))
    cards = root.find_all("article", class_="part-card")
    assert len(cards) == len(ctx[0].parts)
    p4 = root.find_all("article", data_part="p4")[0]
    chips = [li.text() for u in p4.find_all("ul", class_="chips") for li in u.find_all("li")]
    assert 0 < len(chips) <= 4


def test_about_page_registered_with_the_shared_sections(ctx):
    from conftest import REPO
    assert "about.html" in ctx[0].page_paths()
    html = (REPO / "about.html").read_text(encoding="utf-8")
    ids = re.findall(r'<h2 id="([^"]+)"', html)
    assert ids == ["who", "order", "conventions", "using", "facts", "sources", "license"]
    assert '<p id="how-to-use"' in (REPO / "index.html").read_text(encoding="utf-8")
    assert "<!-- sync:header -->" in html and "<!-- sync:footer -->" in html


def test_review1_subtitles_titles_and_number_trust_section():
    """REVIEW-1 flags 2, 3 and 5: no repeated subtitle, no accent span, real facts."""
    import json
    from conftest import REPO
    project = json.loads((REPO / "project.json").read_text(encoding="utf-8"))
    home = (REPO / "index.html").read_text(encoding="utf-8")
    about = (REPO / "about.html").read_text(encoding="utf-8")
    facts = re.search(r'<h2 id="facts".*?<h2 id="sources"', about, re.S).group(0)
    css = (REPO / "assets/css/book.css").read_text(encoding="utf-8")

    assert project["subtitle"] in home
    assert '<div class="zi-title-row"><h1>From Zero to AI Engineer</h1></div>' in home
    assert 'title-accent' not in home and 'title-accent' not in css
    assert project["description"] in about
    for phrase in ('Where a chapter&#x27;s hours chip says', 'planned, not yet reader-calibrated',
                   'What is verified here?', '25 Nov 2026', 'run-the-code.html#how-tests-judge'):
        assert phrase in facts, phrase
    assert 'Chapter hours are planned estimates' not in facts  # REVIEW-2 flag 6
    for selector in ('.chapter h2', '.chapter p', '.anchor', '.chapter .zi-onpage h2'):
        assert selector in css


def test_fact_and_errors(ctx):
    fid, fact = next(iter(ctx[2].items()))
    assert render(ctx, "index.html", "fact", id=fid) == fact.value.replace("&", "&amp;").replace("<", "&lt;")
    with pytest.raises(RenderError) as e:
        render(ctx, "index.html", "nope")
    assert e.value.code == "sync-unknown-region" and "nope in index.html" in e.value.message
    with pytest.raises(RenderError) as e:
        render(ctx, "index.html", "fact", id="zzz")
    assert e.value.code == "fact-unknown"


def test_book_data_is_deterministic(ctx):
    a, b = render_book_data(ctx[0]), render_book_data(ctx[0])
    assert a == b and a.startswith("window.BOOK_DATA = ") and a.endswith(";\n")
    d = json.loads(a[len("window.BOOK_DATA = "):-2])
    assert d["items"]["c5"]["path"] == C5 and d["repo"]["name"] == "ai-engineering-labs"
    assert "paths" not in d
    assert C5 in d["pages"] and "run-the-code.html" in d["pages"]


def test_real_site_sync_is_clean_after_sync(tmp_path, monkeypatch, capsys):
    from conftest import REPO
    dest = tmp_path / "site"
    shutil.copytree(REPO, dest, ignore=shutil.ignore_patterns(".git", "node_modules", ".venv", ".superpowers", "__pycache__"))
    monkeypatch.setenv("BOOK_ROOT", str(dest))
    assert main(["sync"]) == 0
    capsys.readouterr()
    assert main(["sync", "--check"]) == 0
    assert "DRIFT" not in capsys.readouterr().out
    assert main(["sync"]) == 0
    assert "WROTE" not in capsys.readouterr().out


def test_sync_check_reports_drift(tmp_path, monkeypatch, capsys):
    from conftest import REPO
    dest = tmp_path / "site"
    shutil.copytree(REPO, dest, ignore=shutil.ignore_patterns(".git", "node_modules", ".venv", ".superpowers", "__pycache__"))
    monkeypatch.setenv("BOOK_ROOT", str(dest))
    main(["sync"])
    (dest / "assets/data/book-data.js").write_text("stale")
    capsys.readouterr()
    assert main(["sync", "--check"]) == 1
    assert "DRIFT assets/data/book-data.js" in capsys.readouterr().out


def test_sync_with_missing_data_file_is_error_not_traceback(tmp_path, monkeypatch, capsys):
    from conftest import make_root
    root = make_root(tmp_path)
    (root / "data" / "facts.json").unlink()
    monkeypatch.setenv("BOOK_ROOT", str(root))
    assert main(["sync"]) == 1
    assert "ERROR [missing-file]" in capsys.readouterr().err


def _c5_topics(ctx):
    return [t for t in ctx[1]["topics"] if "c5" in t["chapters"]]


def test_chapter_topics_lists_every_topic_once_grouped_by_roadmap(ctx):
    box = parse(render(ctx, C5, "chapter-topics")).find_all("div", class_="zi-topic-chips")[0]
    assert box.attrs["aria-label"] == "In this chapter: roadmap topics"
    topics = _c5_topics(ctx)
    links = box.find_all("a", class_="zi-topic-chip")
    assert sorted(a.attrs["href"] for a in links) == sorted(f"#{topic_anchor(t['id'])}" for t in topics)
    groups = box.find_all("span", class_="zi-topic-group")
    assert len(groups) == len({t["roadmap"] for t in topics})
    assert groups[0].find_all("span", class_="zi-topic-label")[0].text() == "AI Engineer"

def test_chapter_topics_is_empty_for_a_page_without_topics(ctx):
    assert render(ctx, "index.html", "chapter-topics") == ""


def test_topic_anchor_is_a_safe_id():
    assert topic_anchor("ai-engineer:_bPT-x9") == "topic-ai-engineer-_bPT-x9"
    assert topic_anchor("audit:K1") == "topic-audit-K1"


_STOP = {"and", "etc", "the", "of", "a", "an"}


def _words(text: str) -> set[str]:
    """Lower-case words (hyphenated ones kept whole), singularised: "Top-P" matches "top-p", "Penalties" "penalty"."""
    out = set()
    for w in re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)*", text.lower()):
        if w.endswith("ies") and len(w) > 4:
            w = w[:-3] + "y"
        elif w.endswith("s") and len(w) > 3 and not w.endswith("ss"):
            w = w[:-1]
        out.add(w)
    return out


def test_every_c5_topic_anchor_names_its_topic_in_visible_text(ctx):
    """Ruling R8: each roadmap topic's data-topic sits on visible text that names the topic."""
    from conftest import REPO
    page = parse((REPO / C5).read_text(encoding="utf-8"))
    by_id = {n.attrs["id"]: n for n in page.walk() if "id" in n.attrs}
    for t in _c5_topics(ctx):
        node = by_id.get(topic_anchor(t["id"]))
        assert node is not None, f"no element with id {topic_anchor(t['id'])} for {t['label']}"
        assert node.attrs.get("data-topic") == t["id"]
        wanted = {w for w in _words(t["label"]) if w not in _STOP and (len(w) >= 3 or "-" in w)}
        missing = wanted - _words(node.text())
        assert not missing, f"{t['label']!r} ({t['id']}): visible text lacks {sorted(missing)}"
