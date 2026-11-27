"""Deterministic, offline search data from authored main content.

A page's rendered sync output is never indexed: the value the page currently
shows may be older than its source. A section whose whole body is one sync
region falls back to that region's current source value, so it stays findable.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote

from bookkit.checks import Problem
from bookkit.facts import Fact, load_facts
from bookkit.model import Book, BookError
from bookkit.regions import Region, RegionError, replace_regions

_IGNORED = {"script", "style", "nav", "template", "noscript", "form", "button", "footer"}
_IGNORED_CLASSES = {"sidebar", "toc", "stub-banner", "status-banner", "progress-card"}
_VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
_BLOCKS = {"article", "aside", "blockquote", "br", "dd", "details", "div", "dl", "dt", "figcaption", "figure",
           "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "main", "ol", "p", "pre", "section", "summary",
           "table", "td", "th", "tr", "ul", "wbr"}
_HEADINGS = {"h2", "h3", "h4", "h5", "h6"}

# A sync region is replaced by this marker before the page is parsed, so the
# indexer knows that the text came from a generated region without ever reading
# the value the page currently shows.
_SYNC_MARK = re.compile("\x00sync:(\\d+)\x00")


def _text(value: str) -> str:
    return " ".join(unicodedata.normalize("NFC", value).split())


def _excerpt(text: str) -> str:
    if len(text) <= 240:
        return text
    prefix = text[:237]
    return (prefix.rsplit(" ", 1)[0] or prefix) + "..."


def _region_value(region: Region, facts: dict[str, Fact]) -> str:
    """The current value of a sync region, used only as a fallback excerpt.

    Only a fact has a prose value a reader would search for; code and chrome
    regions do not. The value comes from the fact source, never from the page,
    so the index never carries a value the page has yet to be re-synced to.
    """
    if region.name != "fact":
        return ""
    fact = facts.get(region.attrs.get("id", ""))
    return fact.value if fact else ""


@dataclass
class _Section:
    anchor: str = ""
    heading: list[str] = field(default_factory=list)
    body: list[str] = field(default_factory=list)
    # The sync regions this section's body is made of, by marker index.
    sync: list[int] = field(default_factory=list)


class _MainContent(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        # tag, inherited exclusion, section/article id
        self.stack: list[tuple[str, bool, str]] = []
        self.title: list[str] = []
        self.sections = [_Section()]
        self.has_main = False

    def _visible(self) -> bool:
        return bool(self.stack and not self.stack[-1][1] and any(t == "main" for t, _, _ in self.stack))

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr = dict(attrs)
        ignored = bool(self.stack and self.stack[-1][1]) or (
            tag in _IGNORED or bool(set((attr.get("class") or "").split()) & _IGNORED_CLASSES)
            or attr.get("id") == "sidebar" or attr.get("role") == "navigation"
            or "hidden" in attr or attr.get("aria-hidden") == "true" or "data-search-ignore" in attr
        )
        anchor = (attr.get("id") or "") if tag in {"section", "article"} else ""
        if tag not in _VOID:
            self.stack.append((tag, ignored, anchor))
        if ignored or not self._visible():
            return
        if tag == "main":
            self.has_main = True
        if tag in _HEADINGS:
            target = attr.get("id") or next((a for _, _, a in reversed(self.stack) if a), "")
            self.sections.append(_Section(anchor=target))
        if tag in _BLOCKS:
            self.sections[-1].body.append(" ")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in _VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag: str) -> None:
        if self._visible() and tag in _BLOCKS:
            self.sections[-1].body.append(" ")
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data: str) -> None:
        if not self._visible():
            return
        tags = {tag for tag, _, _ in self.stack}
        # Split out the sync markers: they are not text, but they name the
        # generated region the text came from. Each one leaves a word boundary
        # behind, exactly as replacing the region with a space used to, so the
        # surrounding words do not run together.
        parts = _SYNC_MARK.split(data)
        words = parts[0::2]
        marks = [int(part) for part in parts[1::2]]
        words = " ".join(words)
        if "h1" in tags:
            self.title.append(words)
        elif tags & _HEADINGS:
            self.sections[-1].heading.append(words)
        else:
            self.sections[-1].body.append(words)
            self.sections[-1].sync.extend(marks)


def render_search_data(root: Path, book: Book, facts: dict[str, Fact] | None = None) -> str:
    """Return a classic script; URLs are relative to search.html at the site root.

    Missing pages and the search UI itself are omitted. Stubs remain discoverable by
    title, but no placeholder body is treated as a lesson. All statuses come from
    book.json; finding prose never silently promotes a stub or a draft.
    """
    fact_values = load_facts(root) if facts is None else facts
    entries: list[dict[str, str]] = []
    for page in book.page_paths():
        file = root / page
        if page == "search.html" or not file.is_file():
            continue
        try:
            html = file.read_text(encoding="utf-8")
            # A sync region is replaced by a marker, not by its rendered value:
            # indexing the value the page currently shows would need a second
            # sync, and would put a stale value in the index when it drifts.
            values: dict[int, str] = {}
            counter = 0

            def marker(region: Region) -> str:
                nonlocal counter
                index = counter
                counter += 1
                value = _region_value(region, fact_values)
                if value:
                    values[index] = value
                return f"\x00sync:{index}\x00"

            authored = replace_regions(html, page, marker)
        except RegionError as exc:
            raise BookError([Problem("error", "sync-markers", exc.message, page)]) from exc
        except UnicodeDecodeError as exc:
            raise BookError([Problem("error", "sync-encoding", "page is not valid UTF-8", page)]) from exc
        parser = _MainContent()
        parser.feed(authored)
        parser.close()
        if not parser.has_main:
            continue
        item = book.page_item(page)
        title = _text("".join(parser.title)) or item.title
        url = quote(page, safe="/-._~")
        base = {"title": title, "url": url, "section": "", "text": "", "excerpt": "",
                "status": item.status, "milestone": item.milestone, "kind": item.kind}
        if item.status == "stub":
            entries.append(base)
            continue
        # Merge headings without distinct anchors into their page/section rather
        # than inventing fragment IDs or emitting duplicate links.
        by_url = {url: base}
        generated: dict[str, list[str]] = {}
        for section in parser.sections:
            heading = _text("".join(section.heading))
            body = _text("".join(section.body))
            target = url + "#" + quote(section.anchor, safe="-._~") if section.anchor else url
            if target not in by_url:
                by_url[target] = {**base, "url": target, "section": heading, "text": ""}
            entry = by_url[target]
            extra_heading = heading if heading != entry["section"] else ""
            entry["text"] = _text(" ".join((entry["text"], extra_heading, body)))
            for index in section.sync:
                if index in values:
                    generated.setdefault(target, []).append(values[index])
        # A section whose whole body is one sync region has no authored text of
        # its own. Its region is replaced by its current value so the section
        # stays findable, instead of telling the reader that it has no text yet.
        for target, entry in by_url.items():
            if not entry["text"] and generated.get(target):
                entry["text"] = _text(" ".join(generated[target]))
        for entry in by_url.values():
            entry["excerpt"] = _excerpt(entry["text"])
            entries.append(entry)
    data = json.dumps({"version": 1, "entries": entries}, sort_keys=True, indent=1, ensure_ascii=False)
    # Keep the JS safe even if copied into an inline script; rendered text is not HTML.
    for char in "<>&\u2028\u2029":
        data = data.replace(char, f"\\u{ord(char):04x}")
    return "window.SEARCH_DATA = " + data + ";\n"
