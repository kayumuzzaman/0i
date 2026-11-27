#!/usr/bin/env python3
"""One-time migration for AI chapter heads (CONTRACTS-3 items 29, 30, 31).

Chapter heads are authored HTML, not sync regions, so they are edited here and
committed. The migration is idempotent: run it again after adding a chapter.

For every chapter it
  * replaces the old eyebrow with the Node-grammar breadcrumb
    "FROM ZERO TO AI ENGINEER / PART I: HOW LLMS WORK / CHAPTER 4 OF 43";
  * adds a compact "Chapter 4 of 43" line for phones;
  * gives every fact span in .chapter-meta the shared .zi-chip class.

All numbers, dates and qualifiers stay exactly as authored; only the wrapper
class and the breadcrumb wording change (owner-approved A1·9).
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

from bookkit.model import load_book  # noqa: E402
from bookkit.render import _roman  # noqa: E402

BODY_RE = re.compile(r'<body\b[^>]*\bdata-item="([^"]+)"')
META_RE = re.compile(r'<div class="chapter-meta">(.*?)</div>', re.S)
SPAN_RE = re.compile(r'<span(?![^>]*\bzi-chip\b)([^>]*)>')
CHAPTER_RE = re.compile(r'(?=<p class="eyebrow">|<div class="chapter-header">)')


def chip(tag: str) -> str:
    if 'class="' in tag:
        return re.sub(r'class="([^"]*)"', lambda m: f'class="{m.group(1)} zi-chip"', tag, count=1)
    return tag.replace("<span", '<span class="zi-chip"', 1)


def breadcrumb(book, chapter) -> str:
    part = book.item(chapter.part)
    roman = _roman(part.number or 0)
    return (f'FROM ZERO TO AI ENGINEER / PART {roman}: {part.title.upper()} / '
            f'CHAPTER {chapter.number} OF {len(book.chapters)}')


def update(text: str, book, chapter, path: str) -> tuple[str, bool]:
    changed = False
    crumb = breadcrumb(book, chapter)
    safe = (crumb.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
    block = (f'<p class="eyebrow">{safe}</p>\n'
             f'<p class="zi-chapter-pos">Chapter {chapter.number} of {len(book.chapters)}</p>')

    if 'FROM ZERO TO AI ENGINEER / PART' not in text:
        if '<p class="eyebrow">' in text:
            text, n = re.subn(r'<p class="eyebrow">.*?</p>', block, text, count=1, flags=re.S)
            changed = changed or bool(n)
        else:
            match = CHAPTER_RE.search(text) or re.search(r"(?=<h1[ >])", text)
            if match:
                text = text[:match.start()] + block + "\n" + text[match.start():]
                changed = True

    def chip_sub(match: re.Match[str]) -> str:
        nonlocal changed
        body = match.group(1)
        new = SPAN_RE.sub(lambda s: chip(s.group(0)), body)
        if new != body:
            changed = True
        return f'<div class="chapter-meta">{new}</div>'

    text = META_RE.sub(chip_sub, text)
    return text, changed


def main() -> int:
    book = load_book(ROOT)
    chapters = {c.id: c for c in book.chapters}
    touched: list[str] = []
    for path in sorted((ROOT / "chapters").glob("*.html")):
        before = path.read_text(encoding="utf-8")
        item = BODY_RE.search(before)
        if not item or item.group(1) not in chapters:
            continue
        after, changed = update(before, book, chapters[item.group(1)], path.name)
        if changed:
            path.write_text(after, encoding="utf-8")
            touched.append(str(path.relative_to(ROOT)))
    print(f"chapter_heads: updated {len(touched)} chapter heads")
    for name in touched:
        print("  " + name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
