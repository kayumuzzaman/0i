"""Renderers for the sync regions and the generated book-data.js.

NAV5: the header region emits the shell v3 bar and the one menu (``#zi-drawer``)
defined at the top of ``shared/SHELL.md``. There is no sidebar region in the
pages: everything the left panel held is in the menu. Generators never emit a
back-to-top control (shared ``zi.js`` injects one) and never emit a footer link
row.
"""

from __future__ import annotations

import json
import re
from html import escape, unescape
from pathlib import Path

from bookkit.facts import Fact, render_fact
from bookkit.model import Book, Item
from bookkit.regions import Region, RenderError
from bookkit.snippets import render_snippet
from bookkit.urls import rel_prefix

_ROMAN = ("0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII")
# CONTRACTS §3 / SHELL.md §3: exactly this order, with Run the code (AI only).
# The data-ico keys are the ones zi.js recognises for the one-highlight rule.
_BOOKLINKS = (("overview", "Overview", "index.html"),
              ("contents", "Contents", "index.html#contents"),
              ("howto", "How to read this book", "about.html"),
              ("run", "Run the code", "run-the-code.html"),
              ("glossary", "Glossary", "appendix/b-glossary.html"),
              ("map", "Map", "map.html"),
              ("capstone", "Capstone", "capstone.html"))
# The drawer's five books: tile + name + counts only. Each link is relative to
# the page's own prefix; pagecheck allows escapes into the four sibling slugs.
_PROJECTS = (("ai-engineering", "AI Engineering", "43 chapters · 8 projects"),
             ("system-design", "System Design", "108 chapters"),
             ("sql-and-nosql", "SQL and NoSQL", "17 chapters"),
             ("authentication-and-security", "Behind the Login", "40 chapters"),
             ("url-to-pixels", "URL to Pixels", "24 stages"))
_CODESPACES_URL = ("https://codespaces.new/kayumuzzaman/0i"
                   "?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json")
_SEARCH_PLACEHOLDER = "Search AI Engineering…"

_MENU_SVG = ('<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5.5h14M3 10h14M3 14.5h9"/></svg>')
_SEARCH_SVG = ('<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>')
# R3/O7: the shared bar has one quiet control carrying BOTH icons. zi.js shows
# the icon of the theme the button switches to and owns the label/pressed state.
_THEME_MOON_SVG = (
    '<svg data-zi-theme-icon="moon" viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" '
    'focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" '
    'stroke-linejoin="round"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3 4.3 4.3 0 0 0 13 9.5z"/></svg>')
_THEME_SUN_SVG = (
    '<svg data-zi-theme-icon="sun" viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" '
    'focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">'
    '<circle cx="10" cy="10" r="4"/><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2'
    'M4 4l1.4 1.4M14.6 14.6 16 16M16 4l-1.4 1.4M5.4 14.6 4 16"/></svg>')
_CLOSE_SVG = ('<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>')


def _e(text: object) -> str:
    return escape(str(text), quote=True)


def _roman(n: int) -> str:
    return _ROMAN[n] if 0 <= n < len(_ROMAN) else str(n)


def _label(it: Item) -> str:
    """The short label used in the contents tree."""
    if it.kind == "chapter":
        return f"{it.number} · {it.title}"
    if it.kind == "project":
        return f"Project {it.id[1:]} · {it.title}"
    if it.kind == "appendix":
        return f"Appendix {it.id[1:]} · {it.title}"
    return it.title


def _stub(it: Item) -> str:
    if it.status != "stub":
        return ""
    return (f' <span class="toc-ms" aria-hidden="true">{_e(it.milestone)}</span>'
            f'<span class="sr-only">(coming in {_e(it.milestone)})</span>')


def render_robots(book: Book, page_path: str) -> str:
    return '<meta name="robots" content="noindex">\n' if book.page_item(page_path).status == "stub" else ""


def render_status_banner(book: Book, page_path: str) -> str:
    item = book.page_item(page_path)
    if item.status != "stub":
        return ""
    return f'<p class="stub-banner" role="note">Coming in {_e(item.milestone)}. This page is a placeholder.</p>\n'


def _book_link_is_current(target: str, page_path: str) -> bool:
    """A real destination page gets aria-current; an in-page anchor never does.

    On index.html that makes Overview current (until zi.js sees a hash), on
    map.html Map, on capstone.html Capstone, on run-the-code.html Run the code
    and on a chapter none of them — the chapter is current in the contents tree.
    """
    page, sep, _fragment = target.partition("#")
    return not sep and page == page_path


def _booklinks(book: Book, p: str, page_path: str, *, aria_label: str = "This book") -> str:
    """The exact `.zi-booklinks` component in the menu (D3: Codespaces last)."""
    entries = list(_BOOKLINKS)
    if "appendix/b-glossary.html" not in book.page_paths():
        entries = [entry for entry in entries if entry[0] != "glossary"]
    rows = []
    for key, label, target in entries:
        cur = ' aria-current="page"' if _book_link_is_current(target, page_path) else ""
        rows.append(
            f'<li><a href="{p}{target}"{cur}>'
            f'<span class="zi-booklinks-ico" data-ico="{key}" aria-hidden="true"></span>'
            f'<span>{_e(label)}</span></a></li>')
    # D3: the bar's Codespaces anchor moved here unchanged. It had no
    # `data-codespaces` rewrite (book.js only rewrites those in the guide), so
    # none is added: its devcontainer URL must stay exactly as authored.
    rows.append(
        f'<li><a href="{_CODESPACES_URL}" aria-label="Open in Codespaces" title="Open in Codespaces">'
        '<span class="zi-booklinks-ico" data-ico="codespaces" aria-hidden="true"></span>'
        '<span>Open in Codespaces</span></a></li>')
    return (f'<nav class="zi-booklinks" aria-label="{_e(aria_label)}">'
            '<p class="zi-booklinks-label">This book</p><ul>\n'
            + "\n".join(rows) + '\n</ul></nav>')


def _current_part(book: Book, page_path: str) -> str | None:
    """The part that holds this page; only that part starts open (R1 / D2)."""
    # The glossary is a "This book" page in every book, so its menu starts
    # fully collapsed like the other books' glossaries (R1 done-when).
    if page_path == "appendix/b-glossary.html":
        return None
    if page_path.startswith("appendix/"):
        return "appendix"
    item = book.page_item(page_path)
    if item.kind == "part":
        return item.id
    if item.kind in ("chapter", "project", "capstone"):
        return item.part
    return None


def _toc(book: Book, p: str, page_path: str) -> str:
    """One `<details>` per part; only the current part is `open` (R1)."""
    current = _current_part(book, page_path)
    parts = []
    for part in book.parts:
        kids = [*(c for c in book.chapters if c.part == part.id),
                *(x for x in book.projects if x.part == part.id)]
        # F1.1: restore the link to every part page. It is the first item in the
        # group rather than inside <summary>, so the disclosure stays toggleable
        # by keyboard without the link swallowing Space/Enter. O5: it is styled
        # as a muted "Part overview →" row, not as a chapter.
        overview = (f'          <li><a class="zi-side-overview" href="{p}{_e(part.path)}">'
                    f'Part overview</a></li>\n')
        rows = overview + "\n".join(
            f'          <li><a href="{p}{_e(k.path)}"'
            f'{" aria-current=\"page\"" if k.path == page_path and k.kind != "capstone" else ""}'
            f'>{_e(_label(k))}</a>{_stub(k)}</li>' for k in kids)
        count = sum(1 for c in book.chapters if c.part == part.id)
        roman = _roman(part.number or 0)
        name = f"Part {roman} · {part.title}"
        meta = f"Part {roman} · {count} chapter{'s' if count != 1 else ''}"
        opened = " open" if part.id == current else ""
        parts.append(
            f'      <details class="zi-side-part" data-part="{_e(part.id)}"{opened}>\n'
            f'        <summary><span class="zi-side-part-name">{_e(name)}</span>'
            f'<span class="zi-side-part-meta">{_e(meta)}</span></summary>\n'
            f'        <ol>\n{rows}\n        </ol>\n'
            f'      </details>')
    rows = "\n".join(
        f'          <li><a href="{p}{_e(a.path)}">{_e(_label(a))}</a></li>'
        for a in book.appendices)
    opened = " open" if current == "appendix" else ""
    parts.append(
        f'      <details class="zi-side-part" data-part="appendix"{opened}>\n'
        f'        <summary><span class="zi-side-part-name">Appendices</span>'
        f'<span class="zi-side-part-meta">{len(book.appendices)} appendices</span></summary>\n'
        f'        <ol>\n{rows}\n        </ol>\n'
        f'      </details>')
    return ('<nav class="zi-side-toc" aria-label="Contents">\n'
            '  <h2 class="zi-side-toc-label">Contents</h2>\n'
            + "\n".join(parts) + '\n</nav>')


def _side_head(book: Book) -> str:
    return (f'<div class="zi-side-head"><span class="zi-side-mark" aria-hidden="true">0i</span>'
            f'<b class="zi-side-name">AI Engineering</b>'
            f'<span class="zi-side-count">{len(book.chapters)} chapters</span></div>')


def _drawer_contents(book: Book, p: str, page_path: str) -> str:
    """The menu's book block: head, This book, Contents and chapter position."""
    item = book.page_item(page_path)
    pos = ""
    if item.kind == "chapter" and item.number:
        pos = f'\n  <p class="zi-side-pos">You are on <b>{item.number}</b> / {len(book.chapters)}</p>'
    return (f'  {_side_head(book)}\n'
            f'  {_booklinks(book, p, page_path, aria_label="This book")}\n'
            f'  {_toc(book, p, page_path)}{pos}')


def _drawer_books(p: str, book: Book) -> str:
    rows = []
    for slug, title, meta in _PROJECTS:
        detail = (f"{len(book.chapters)} chapters · {len(book.projects)} projects"
                  if slug == "ai-engineering" else meta)
        cur = ' aria-current="page"' if slug == "ai-engineering" else ""
        # This book's own home is local; the other four are siblings in public/.
        href = f"{p}index.html" if slug == "ai-engineering" else f"{p}../{slug}/index.html"
        rows.append(
            f'    <li><a href="{href}" data-book="{slug}"{cur}>'
            f'<span class="zi-mark" aria-hidden="true">0i</span>'
            f'<span><b>{_e(title)}</b><small>{_e(detail)}</small></span></a></li>')
    return "\n".join(rows)


def _header(book: Book, p: str, page_path: str) -> str:
    """Shell v3: the one shared bar and the single menu. No left panel (R5)."""
    books = _drawer_books(p, book)
    contents = _drawer_contents(book, p, page_path)
    return f"""<script defer src="{p}assets/js/code-tabs.js"></script>
<header class="zi-bar" data-zi-bar>
  <button class="zi-iconbtn zi-bar-menu" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="zi-drawer" data-zi-drawer-open>{_MENU_SVG}</button>
  <a class="zi-brand" href="{p}../" aria-label="0i — Zero Index, home"><span class="zi-mark" aria-hidden="true">0i</span></a>
  <span class="zi-bar-sep" aria-hidden="true">/</span>
  <a class="zi-bar-book" href="{p}index.html" aria-label="AI Engineering — home"><span class="book-full">AI Engineering</span></a>
  <button class="zi-bar-search" type="button" data-zi-search aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /" aria-label="{_SEARCH_PLACEHOLDER}" aria-labelledby="zi-search-label zi-search-key">{_SEARCH_SVG}<span class="zi-bar-search-text" id="zi-search-label">{_SEARCH_PLACEHOLDER}</span><kbd class="zi-kbd" id="zi-search-key" data-zi-kbd>Ctrl K</kbd></button>
  <div class="zi-bar-actions">
    <button type="button" class="zi-iconbtn theme-toggle" data-zi-theme-toggle aria-label="Switch to dark theme" aria-pressed="false">{_THEME_MOON_SVG}{_THEME_SUN_SVG}</button>
  </div>
</header>
<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden>
  <div class="zi-drawer-head"><span class="zi-drawer-title">Menu</span><button class="zi-iconbtn" type="button" aria-label="Close menu" data-zi-drawer-close>{_CLOSE_SVG}</button></div>
  <p class="zi-drawer-label">Five books</p>
  <ul class="zi-drawer-books">
{books}
  </ul>
  <hr class="zi-menu-sep" aria-hidden="true">
{contents}
  <p class="zi-drawer-note">0i always opens the site home. The book name opens this book's home.</p>
</nav>"""


def _facts_checked(facts: dict[str, Fact]) -> str:
    """Month and year of the latest fact check (the Node books' footer format)."""
    dates = [f.checked for f in facts.values()]
    return max(dates).strftime("%B %Y") if dates else ""


def _footer(book: Book, p: str, facts: dict[str, Fact]) -> str:
    checked = _facts_checked(facts)
    facts_line = f"Facts last checked {checked} · " if checked else "Facts checked in this book · "
    return (f'<footer class="zi-foot">\n'
            f'  <div class="zi-foot-top">'
            f'<p class="zi-foot-brand">0i / AI Engineering · {_e(book.edition)} edition</p>'
            f'<p class="zi-foot-tagline">Every claim cited, every version stamped.</p></div>\n'
            f'  <p class="zi-foot-facts">{facts_line}'
            f'<a href="{p}appendix/a-roadmap-map.html#sources">Sources and acknowledgements</a>'
            f' · © Kayumuzzaman Robin</p>\n'
            f'</footer>')


def _hours(hours: float) -> str:
    """Reading time from data/book.json, never an invented figure."""
    return f"{hours:g} h"


def _page_lede(root: Path | None, page_path: str) -> str:
    """The chapter's authored one-line summary (its `zi-lede`), verbatim."""
    if root is None:
        return ""
    try:
        html = (Path(root) / page_path).read_text(encoding="utf-8")
    except OSError:
        return ""
    match = re.search(r'<p class="zi-lede">(.*?)</p>', html, re.S)
    if not match:
        return ""
    text = unescape(re.sub(r"<[^>]+>", "", match.group(1))).strip()
    return _e(text)


def _book_hours(book: Book) -> tuple[float, float]:
    """Reading and hands-on hours, separately, straight from data/book.json."""
    return (sum(c.reading for c in book.chapters),
            sum(c.hands_on for c in book.chapters))


def _home_stats(book: Book) -> str:
    """Chapter / part counts and reading hours come only from data/book.json."""
    reading, _ = _book_hours(book)
    chips = "".join(
        f'<a class="dchip zi-chip" href="#part-{_e(part.id)}">{_e(part.title)} '
        f'<span class="n">{sum(1 for c in book.chapters if c.part == part.id)}</span></a>'
        for part in book.parts)
    return (f'<p class="statline"><span><b>{len(book.chapters)}</b> chapters</span>'
            f'<span class="sep">/</span><span><b>{len(book.parts)}</b> parts</span>'
            f'<span class="sep">/</span><span><b>{reading:g}h</b> of reading</span></p>\n'
            f'<div class="strip">{chips}</div>')


def _home_status(book: Book) -> str:
    reading, hands_on = _book_hours(book)
    return (f'<p class="status" id="home-status">All {len(book.chapters)} chapters are published, '
            f'about {reading:g} hours of reading and {hands_on:g} hours hands-on.</p>')


def _home_map(book: Book) -> str:
    """D2: one compact link per part; every target is a card in Browse by topic."""
    cards = []
    for part in book.parts:
        count = sum(1 for c in book.chapters if c.part == part.id)
        cards.append(
            f'<a class="partmap" href="#part-{_e(part.id)}">'
            f'<span class="part-no zi-chip is-book">Part {_roman(part.number or 0)}</span>'
            f'<b>{_e(part.title)}</b>'
            f'<span class="part-count">{count} chapter{"s" if count != 1 else ""}</span></a>')
    return '<div class="partmap-grid">\n' + "\n".join(cards) + '\n</div>'


def _home_toc(book: Book, p: str, root: Path | None) -> str:
    """The shared home's part cards: chapter rows, part projects, appendices."""
    sections = []
    for part in book.parts:
        rows = []
        for chapter in (c for c in book.chapters if c.part == part.id):
            summary = _page_lede(root, chapter.path)
            summary_html = f'<span class="sum">{summary}</span>' if summary else ""
            rows.append(
                f'<li data-slug="{_e(chapter.id)}"><a href="{p}{_e(chapter.path)}">'
                f'<span class="num">{chapter.number}</span>'
                f'<span class="what"><span class="title">{_e(chapter.title)}</span>{summary_html}</span>'
                f'<span class="state" data-minutes="{_e(_hours(chapter.hours))}">{_e(_hours(chapter.hours))}</span>'
                f'</a></li>')
        for project in (x for x in book.projects if x.part == part.id):
            kind = f'<span class="sum">{_e(project.summary)}</span>' if project.summary else ""
            rows.append(
                f'<li data-slug="{_e(project.id)}"><a href="{p}{_e(project.path)}">'
                f'<span class="num">Project {_e(project.letter) if project.letter else ""}</span>'
                f'<span class="what"><span class="title">{_e(project.title)}</span>{kind}</span>'
                f'<span class="state">{_e(_hours(project.hours))}</span></a></li>')
        count = sum(1 for c in book.chapters if c.part == part.id)
        sections.append(
            f'<section class="part zi-panel" id="part-{_e(part.id)}">\n'
            f'<div class="part-head"><h2><span class="part-no zi-chip is-book">Part '
            f'{_roman(part.number or 0)}</span>{_e(part.title)}</h2>'
            f'<span class="part-count">{count} of {count} published</span></div>\n'
            f'<ol class="chapters">\n' + "\n".join(rows) + '\n</ol>\n</section>')
    # The appendices follow Part IX in the same row style.
    appendix_rows = "\n".join(
        f'<li data-slug="{_e(a.id)}"><a href="{p}{_e(a.path)}">'
        f'<span class="num">Appendix {_e(a.letter) if a.letter else ""}</span>'
        f'<span class="what"><span class="title">{_e(a.title)}</span></span>'
        f'<span class="state">Reference</span></a></li>'
        for a in book.appendices)
    sections.append(
        '<section class="part zi-panel" id="part-appendices">\n'
        '<div class="part-head"><h2><span class="part-no zi-chip is-book">Appendices</span></h2>'
        f'<span class="part-count">{len(book.appendices)} of {len(book.appendices)} published</span></div>\n'
        f'<ol class="chapters">\n{appendix_rows}\n</ol>\n</section>')
    return "\n".join(sections)


def _roadmap_grid(book: Book, roadmap: dict, p: str) -> str:
    """The detailed topic grid, moved from the home to map.html (D2)."""
    cards = []
    for part in book.parts:
        chapters = [c for c in book.chapters if c.part == part.id]
        ids = {c.id for c in chapters}
        labels: list[str] = []
        for t in roadmap.get("topics", []):
            if t.get("roadmap") == "ai-engineer" and t.get("depth") == "deep" and ids & set(t.get("chapters", [])):
                if t["label"] not in labels:
                    labels.append(t["label"])
        modifiers = {"core": "is-book", "elective": "is-mint", "advanced": "is-rose"}
        rows = "".join(
            f'<li><a href="{p}{_e(c.path)}">{_e(_label(c))}</a> '
            f'<span class="zi-chip {modifiers.get(c.tag, "is-quiet")}">{_e(c.tag)}</span></li>'
            for c in chapters)
        chips = ""
        if labels[:4]:
            items = "".join(f'\n    <li class="zi-chip">{_e(x)}</li>' for x in labels[:4])
            chips = f'\n  <ul class="chips" aria-label="Roadmap topics">{items}\n  </ul>'
        cards.append(
            f'<article class="part-card" data-part="{part.id}">\n  <p class="part-num">Part {_roman(part.number or 0)}</p>\n'
            f'  <h3><a href="{p}{_e(part.path)}">{_e(part.title)}</a></h3>\n  <ol class="part-chapters">{rows}</ol>{chips}\n</article>')
    return "\n".join(cards)


_ROADMAP_NAMES = {
    "ai-engineer": "AI Engineer", "ai-agents": "AI Agents", "prompt-engineering": "Prompt Engineering",
    "ai-red-teaming": "AI Red Teaming", "ai-product-builder": "AI Product Builder", "mlops": "MLOps",
    "inference-engineering": "Inference Engineering", "claude-code": "Claude Code", "vibe-coding": "Vibe Coding",
    "forward-deployed-engineer": "Forward Deployed Engineer", "audit": "Practice gaps",
}
_ROADMAP_ORDER = tuple(_ROADMAP_NAMES)


def topic_anchor(topic_id: str) -> str:
    """The id of the element that teaches a roadmap topic on its chapter page."""
    return "topic-" + re.sub(r"[^A-Za-z0-9_-]", "-", topic_id)


_SECTION_NUMBER_RE = re.compile(r"^\s*(\d+\.\d+)\b")
_HEADING_RE = re.compile(r"<h([1-6])\b[^>]*>.*?</h\1\s*>", re.S | re.I)


def _topic_sections(root: Path | None, page_path: str) -> dict[str, str]:
    """Map every authored element id to the number of its nearest numbered heading.

    O3: only a number actually written in the page may be appended to a chip.
    An unnumbered heading clears the current number, so no target can inherit a
    section it is not in.
    """
    if root is None:
        return {}
    try:
        html = (Path(root) / page_path).read_text(encoding="utf-8")
    except OSError:
        return {}
    sections: dict[str, str] = {}
    current = ""
    pos = 0
    for m in _HEADING_RE.finditer(html):
        for element_id in re.findall(r'\bid="([^"]+)"', html[pos:m.start()]):
            sections[element_id] = current
        heading = re.sub(r"<[^>]+>", "", m.group(0)).strip()
        number = _SECTION_NUMBER_RE.match(heading)
        current = number.group(1) if number else ""
        pos = m.end()
    for element_id in re.findall(r'\bid="([^"]+)"', html[pos:]):
        sections[element_id] = current
    return sections


def _chapter_topics(book: Book, roadmap: dict, page_path: str, *, root: Path | None = None) -> str:
    """SHELL §5: roadmap topics as chips grouped by roadmap, inside `.zi-onpage`.

    R2 puts each group label on its own line above its chips (the CSS lives in
    the book's stylesheet); O3 disambiguates repeated labels with the target's
    authored section number, never an invented one.
    """
    item = book.page_item(page_path)
    topics = [t for t in roadmap.get("topics", []) if item.id in t.get("chapters", [])]
    if not topics:
        return ""
    sections = _topic_sections(root, page_path)
    groups = []
    for slug in sorted({t["roadmap"] for t in topics},
                       key=lambda s: (_ROADMAP_ORDER.index(s) if s in _ROADMAP_ORDER else len(_ROADMAP_ORDER), s)):
        grouped = sorted((t for t in topics if t["roadmap"] == slug),
                         key=lambda t: (t["label"].strip().lower(), t["id"]))
        # O3: roadmap.sh has several nodes that share a label. Same label in
        # different sections -> suffix each with its authored section number.
        # Same label taught in the same section (or with no section) -> one chip
        # "Label ×N" pointing at the first passage, so no two chips look alike.
        chips = []
        by_label: dict[str, list] = {}
        for t in grouped:
            by_label.setdefault(t["label"].strip(), []).append(t)
        for label, same in by_label.items():
            buckets: dict[str, list] = {}
            for t in same:
                buckets.setdefault(sections.get(topic_anchor(t["id"]), ""), []).append(t)
            for section, ts in buckets.items():
                text = label
                if len(buckets) > 1 and section:
                    text = f"{label} · {section}"
                title = ""
                if len(ts) > 1:
                    text = f"{text} ×{len(ts)}"
                    title = (f' title="{len(ts)} roadmap.sh topics named {_e(label)} are taught'
                             f'{" in " + _e(section) if section else " here"}"')
                chips.append(
                    f'    <a class="zi-topic-chip" href="#{_e(topic_anchor(ts[0]["id"]))}"{title}>{_e(text)}</a>')
        groups.append(
            f'  <span class="zi-topic-group"><span class="zi-topic-label">{_e(_ROADMAP_NAMES.get(slug, slug))}</span>\n'
            + "\n".join(chips) + '\n  </span>')
    intro = (f'  <p>This chapter teaches {len(topics)} roadmap topic'
             f'{"s" if len(topics) != 1 else ""}. Each link jumps to the passage that teaches it.</p>\n')
    return ('<div class="zi-topic-chips" aria-label="In this chapter: roadmap topics">\n'
            + intro + "\n".join(groups) + '\n</div>')


def render_region(book: Book, roadmap: dict, facts: dict[str, Fact], page_path: str, region: Region,
                  *, root: Path | None = None) -> str:
    p = rel_prefix(page_path)
    match region.name:
        case "code" | "output":
            return render_snippet(root, region)
        case "header":
            return _header(book, p, page_path)
        case "sidebar":
            # NAV5 R5: pages no longer carry this region. Keep the no-op so a
            # stale page cannot resurrect the NAV4 left panel on sync.
            return ""
        case "footer":
            return _footer(book, p, facts)
        case "robots":
            return render_robots(book, page_path)
        case "status-banner":
            return render_status_banner(book, page_path)
        case "home-stats":
            return _home_stats(book)
        case "home-status":
            return _home_status(book)
        case "home-map":
            return _home_map(book)
        case "home-toc":
            return _home_toc(book, p, root)
        case "roadmap-grid":
            return _roadmap_grid(book, roadmap, p)
        case "chapter-topics":
            return _chapter_topics(book, roadmap, page_path, root=root)
        case "fact":
            return _e(render_fact(facts, region))
    raise RenderError("sync-unknown-region", f"{region.name} in {page_path}")


def render_book_data(book: Book) -> str:
    # Learning paths are gone (PLAN-4 R6 / D1): the progress card tracks `last`
    # and `opened`, not a path. `items` stays for the fork/label data it still serves.
    data = {
        "edition": book.edition,
        "repo": {"owner": book.repo_owner, "name": book.repo_name},
        "items": {it.id: {"hours": it.hours, "kind": it.kind, "title": it.title, "path": it.path}
                  for it in book.all_items()},
        "pages": list(book.page_paths()),
    }
    return "window.BOOK_DATA = " + json.dumps(data, sort_keys=True, indent=1, ensure_ascii=False) + ";\n"
