#!/usr/bin/env python3
"""Idempotent migration of the AI book's authored HTML to shell v3 (NAV5).

Page heads, the reading frame, the chapter head, the contents box, sources and
the pager are authored HTML (not sync regions), so ``make sync`` cannot change
them. This script edits them in place and can be run again safely: the NAV4
stages below are kept as the record, and the NAV5 stages remove the retired
two-column frame and normalise the eyebrow and reading chip.

Usage:  python3 tools/shell_v2.py <frame|head|all> [--check]
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = ("chapters", "parts", "appendix", "projects")
TOP = ("index.html", "map.html", "capstone.html", "run-the-code.html")


def targets() -> list[Path]:
    files = [ROOT / name for name in TOP]
    for folder in FOLDERS:
        files.extend(sorted((ROOT / folder).glob("*.html")))
    return [p for p in files if p.is_file()]


# --- stage: frame -----------------------------------------------------------

def frame(text: str) -> str:
    text = text.replace('<a class="skip-link" href="#main">',
                        '<a class="zi-skip skip-link" href="#main">', 1)
    text = text.replace('<main id="main">',
                        '<main class="zi-main" id="main" tabindex="-1">', 1)
    # NAV5 R5: no left panel and no two-column grid. The menu already carries
    # every link the sidebar carried, so the whole sync region goes with it.
    text = re.sub(r'<!-- sync:sidebar -->.*?<!-- /sync:sidebar -->\n?', '', text, flags=re.S)
    text = text.replace('<div class="zi-shell">\n', '', 1)
    text = re.sub(r'</div>\n(<!-- sync:footer -->)', r'\1', text, count=1)
    # SHELL.md: the #top anchor is replaced by zi.js's floating button.
    text = re.sub(r'(<header\b[^>]*?) id="top"', r'\1', text, count=1)
    return text


# --- stage: head ------------------------------------------------------------

PLAY_SVG = ('<svg data-zi-listen-play viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" '
            'focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" '
            'stroke-linecap="round" stroke-linejoin="round"><path d="M3 8v4h3l4 3V5L6 8H3z"/>'
            '<path d="M13 7a4 4 0 0 1 0 6M15 5a7 7 0 0 1 0 10"/></svg>')
PAUSE_SVG = ('<svg data-zi-listen-pause viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" '
             'focusable="false" fill="currentColor"><rect x="5" y="4" width="3.5" height="12" rx="1"/>'
             '<rect x="11.5" y="4" width="3.5" height="12" rx="1"/></svg>')
LISTEN = ('<button class="zi-listen" type="button" aria-pressed="false" '
          'aria-label="Listen to this chapter" '
          'title="Uses your browser\'s voice when available; code and interactive controls are not narrated.">'
          + PLAY_SVG + PAUSE_SVG + '<span class="zi-listen-label">Listen</span></button>')
NOTE = "Uses your browser's voice when available; code and interactive controls are not narrated."


def shorten_hours(chips: str) -> str:
    def sub(m: re.Match[str]) -> str:
        total, detail = m.group(1), m.group(2).strip()
        return (f'<span class="zi-chip" title="{detail}">{total} h total</span>')
    return re.sub(r'<span class="zi-chip">Total:\s*([\d.]+)\s*h\s*\(([^)]*)\)</span>', sub, chips)


HEAD_RE = re.compile(
    r'<p class="eyebrow">(?P<crumb>[^<]*)</p>\s*'
    r'<p class="zi-chapter-pos">(?P<pos>[^<]*)</p>\s*'
    r'<h1>(?P<h1>.*?)</h1>\s*'
    r'(?P<lede><p class="lede">.*?</p>\s*)?'
    r'(?P<meta><div class="chapter-meta">.*?</div>\s*)?'
    r'(?P<status><p id="listen-status"[^>]*>.*?</p>\s*)?', re.S)


def standard_head(m: re.Match[str]) -> str:
    crumb = m.group("crumb").strip()
    crumbs = crumb.replace("FROM ZERO TO AI ENGINEER / ", "From Zero to AI Engineer / ")
    crumbs = re.sub(r'(?i) / PART (\w+): ', lambda x: ' / Part ' + x.group(1) + ' · ', crumbs)
    crumbs = re.sub(r'(?i) / CHAPTER (\d+) OF (\d+)', r' / Chapter \1 of \2', crumbs)
    h1 = m.group("h1").strip()
    lede = m.group("lede") or ""
    lede = lede.replace('<p class="lede">', '<p class="zi-lede">').strip()
    meta = m.group("meta") or ""
    meta = shorten_hours(meta)
    chips = ""
    if meta:
        inner = re.sub(r'</?div class="chapter-meta">', '', meta).strip()
        # The listen button moves into the title row; the rest are factual chips.
        inner = re.sub(r'<button\b[^>]*data-listen[^>]*>.*?</button>', '', inner, flags=re.S).strip()
        inner = re.sub(r'\s*<span class="zi-chip">Verified.*?</span>', '', inner, flags=re.S)
        chips = f'<div class="zi-chips">{inner}</div>'
    return (f'<header class="zi-chead">\n'
            f'<p class="zi-crumbs">{crumbs}</p>\n'
            f'<p class="zi-chapter-pos">{m.group("pos")}</p>\n'
            f'<div class="zi-title-row"><h1>{h1}</h1>{LISTEN}</div>\n'
            + (lede + '\n' if lede else '')
            + (chips + '\n' if chips else '')
            + '</header>\n')


def capstone_head(text: str) -> str:
    """Build-log chapters: keep their authored block, add crumbs and move Listen up."""
    def crumb_sub(m: re.Match[str]) -> str:
        crumb = m.group(1).strip()
        crumbs = crumb.replace("FROM ZERO TO AI ENGINEER / ", "From Zero to AI Engineer / ")
        crumbs = re.sub(r'(?i) / PART (\w+): ', lambda x: ' / Part ' + x.group(1) + ' · ', crumbs)
        crumbs = re.sub(r'(?i) / CHAPTER (\d+) OF (\d+)', r' / Chapter \1 of \2', crumbs)
        return f'<p class="zi-crumbs">{crumbs}</p>'
    text = re.sub(r'<p class="eyebrow">([^<]*)</p>', crumb_sub, text, count=1)
    if '<header class="zi-chead">' not in text:
        text = text.replace('<p class="zi-crumbs">', '<header class="zi-chead">\n<p class="zi-crumbs">', 1)
        end = text.find('</div>\n', text.find('<div class="chapter-header">'))
        # Close the head after the build-note's chapter-header block.
        marker = '</div>\n<section id="build-log-'
        idx = text.find(marker)
        if idx < 0:
            marker = '</div>\n<section'
            idx = text.find(marker)
        if idx >= 0:
            text = text[:idx + len('</div>\n')] + '</header>\n' + text[idx + len('</div>\n'):]
    # Move the Listen control beside the h1.
    m = re.search(r'<div class="chapter-actions">\s*<button\b[^>]*data-listen[^>]*>.*?</button>\s*</div>', text, re.S)
    if m:
        text = text[:m.start()] + text[m.end():]
        text = re.sub(r'(<h1>.*?</h1>)', r'<div class="zi-title-row">\1' + LISTEN + '</div>', text, count=1, flags=re.S)
    return text


def head(text: str) -> str:
    # Remove the visible note under the head; its words now live in the tooltip
    # and in "How to read this book" (D7).
    text = re.sub(r'\n?<p id="listen-status"[^>]*>' + re.escape(NOTE) + r'</p>\n?', '\n', text)

    # Use a placeholder so removing the later On-this-page nav cannot invalidate
    # the offsets of the topics region (non-chapter pages keep it in place).
    region = ""
    tm = re.search(r'<!-- sync:chapter-topics -->.*?<!-- /sync:chapter-topics -->', text, re.S)
    if tm:
        region = tm.group(0)
        text = text[:tm.start()] + '<!--NAV4-TOPICS-->' + text[tm.end():]

    onpage = ""
    m = re.search(r'<nav class="chapter-on-page" aria-label="On this page">.*?</nav>', text, re.S)
    if m:
        onpage = m.group(0).replace('<nav class="chapter-on-page"', '<nav class="zi-onpage"', 1)
        text = text[:m.start()] + text[m.end():]

    if region:
        if onpage:
            onpage = onpage.replace('</nav>', region + '\n</nav>', 1)
            text = text.replace('<!--NAV4-TOPICS-->', '', 1)
        else:
            text = text.replace('<!--NAV4-TOPICS-->', region, 1)

    if '<div class="chapter-header">' in text:
        text = capstone_head(text)
    else:
        text = HEAD_RE.sub(standard_head, text, count=1)

    if onpage:
        ci = text.find('<header class="zi-chead">')
        if ci >= 0:
            hi = text.find('</header>', ci)
            text = text[:hi] + onpage + '\n' + text[hi:]
        else:
            # A non-chapter page with an authored contents box.
            anchor = '<main class="zi-main" id="main" tabindex="-1">'
            text = text.replace(anchor, anchor + '\n' + onpage, 1)
    return text


def repair(text: str) -> str:
    """Tidy up a first-pass migration: duplicate eyebrow and misplaced contents."""
    # A build-log head kept its old eyebrow as well as the new breadcrumb.
    text = re.sub(r'(<p class="zi-crumbs">[^<]*</p>\n)<p class="eyebrow">[^<]*</p>\n',
                  r'\1', text, count=1)
    # The old chapter-meta closing div survived the chips conversion.
    text = text.replace('</div></div>\n<nav class="zi-onpage"', '</div>\n<nav class="zi-onpage"')
    # The frame must wrap the sidebar AND the main column, not start at main.
    if '<div class="zi-shell">\n<main class="zi-main"' in text:
        text = text.replace('<div class="zi-shell">\n<main class="zi-main"', '<main class="zi-main"', 1)
        text = text.replace('<!-- sync:sidebar -->', '<div class="zi-shell">\n<!-- sync:sidebar -->', 1)
    shell = text.find('<div class="zi-shell">')
    m = re.search(r'<nav class="zi-onpage" aria-label="On this page">.*?</nav>', text, re.S)
    if not (m and shell >= 0 and m.start() < shell):
        return text
    block = m.group(0)
    text = text[:m.start()] + text[m.end():]
    text = text.replace('\n\n\n', '\n\n')
    ci = text.find('<header class="zi-chead">')
    if ci < 0:
        return text + '\n' + block
    hi = text.find('</header>', ci)
    return text[:hi] + block + '\n' + text[hi:]


# --- stage: end -------------------------------------------------------------

def end(text: str) -> str:
    text = text.replace('<section id="sources">', '<section id="sources" class="zi-sources">')

    def pager_sub(m: re.Match[str]) -> str:
        body = m.group(1)
        links = re.findall(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', body, re.S)
        cards = []
        for href, label in links:
            label = re.sub(r'<[^>]+>', '', label).strip()
            prev = label.lower().startswith('previous')
            kind = 'Previous' if prev else 'Next'
            title = re.sub(r'^(?:Previous|Next)\s*·\s*', '', label).strip()
            cards.append(f'<a class="zi-pager-card" href="{href}" rel="{"prev" if prev else "next"}">'
                         f'<span>{kind}</span><b>{title}</b></a>')
        return ('<nav class="zi-pager" aria-label="Chapter navigation">\n  '
                + '\n  '.join(cards) + '\n</nav>')
    return re.sub(r'<nav class="chapter-pagination"[^>]*>(.*?)</nav>', pager_sub, text, flags=re.S)


LISTEN_RE = re.compile(r'<button\b(?P<attrs>[^>]*\bdata-listen\b[^>]*)>(?P<label>.*?)</button>', re.S)


def _crumbs_from(text: str) -> str:
    crumb = text.strip()
    crumb = crumb.replace("FROM ZERO TO AI ENGINEER / ", "From Zero to AI Engineer / ")
    crumb = re.sub(r'(?i) / PART (\w+): ', lambda x: ' / Part ' + x.group(1) + ' · ', crumb)
    crumb = re.sub(r'(?i) / CHAPTER (\d+) OF (\d+)', r' / Chapter \1 of \2', crumb)
    return crumb


def variant_b_head(text: str) -> str:
    """Chapters 16-28 put the h1 in `.chapter-topics` after an aside and chips."""
    start = text.find('<p class="eyebrow">')
    if start < 0:
        return text
    topics = re.search(r'<div class="chapter-topics">(.*?)</div>', text[start:], re.S)
    if not topics:
        return text
    ts, te = start + topics.start(), start + topics.end()
    block = text[start:te]
    cm = re.search(r'<div class="chapter-meta">(.*?)</div>', block, re.S)
    chips = re.sub(r'<button\b[^>]*data-listen[^>]*>.*?</button>', '', cm.group(1) if cm else '', flags=re.S)
    chips = shorten_hours(chips)
    chips = re.sub(r'<span class="zi-chip">Verified.*?</span>', '', chips, flags=re.S).strip()
    h1 = re.search(r'<h1>(.*?)</h1>', block, re.S)
    lead = re.search(r'<p class="lead">(.*?)</p>', block, re.S)
    verified = re.search(r'<aside class="verified-detail".*?</aside>', block, re.S)
    crumb = re.search(r'<p class="eyebrow">([^<]*)</p>', block)
    if not h1:
        return text
    parts = [f'<p class="zi-crumbs">{_crumbs_from(crumb.group(1) if crumb else "")}</p>']
    pos = re.search(r'<p class="zi-chapter-pos">([^<]*)</p>', block)
    if pos:
        parts.append(f'<p class="zi-chapter-pos">{pos.group(1)}</p>')
    parts.append(f'<div class="zi-title-row"><h1>{h1.group(1).strip()}</h1>{LISTEN}</div>')
    if lead:
        parts.append(f'<p class="zi-lede">{lead.group(1).strip()}</p>')
    if chips:
        parts.append(f'<div class="zi-chips">{chips}</div>')
    if verified:
        parts.append(verified.group(0))
    new = '<header class="zi-chead">\n' + '\n'.join(parts) + '\n</header>'
    return text[:start] + new + text[te:]


def finish(text: str, *, glossary: bool = False) -> str:
    if '<div class="chapter-topics">' in text and '<div class="zi-title-row">' not in text:
        text = variant_b_head(text)
    # R11: the glossary has no Listen control at all.
    if glossary:
        text = LISTEN_RE.sub('', text)
    else:
        text = LISTEN_RE.sub(lambda m: m.group(0) if 'zi-listen' in m.group("attrs") else LISTEN, text)

    # Put the control beside h1 where an earlier head shape left it in the chips.
    if not glossary and '<h1>' in text and '<div class="zi-title-row">' not in text:
        first = re.search(r'<button class="zi-listen"[^\n]*?</button>', text, re.S)
        if first:
            text = text[:first.start()] + text[first.end():]
            text = re.sub(r'(<h1>.*?</h1>)', r'<div class="zi-title-row">\1' + LISTEN + '</div>',
                          text, count=1, flags=re.S)
    # Keep exactly one control per page; duplicates came from the two old shapes.
    buttons = list(re.finditer(r'<button class="zi-listen".*?</button>', text, re.S))
    if len(buttons) > 1:
        keep = buttons[0]
        for b in reversed(buttons[1:]):
            text = text[:b.start()] + text[b.end():]

    # The sr-only status spans are obsolete: state is now aria-pressed + tooltip.
    text = re.sub(r'<span id="listen-status"[^>]*></span>\s*', '', text)
    text = re.sub(r'\n?<p id="listen-status"[^>]*>.*?</p>\n?', '\n', text, flags=re.S)
    text = text.replace('<p class="lead">', '<p class="zi-lede">')
    text = text.replace('<div class="chapter-meta">', '<div class="zi-chips">')
    # Reference pages (glossary, appendices) still have a plain eyebrow + h1.
    if '<header class="zi-chead">' not in text and '<section class="hero">' not in text:
        main = text.find('<main class="zi-main"')
        m = re.search(r'<p class="eyebrow">([^<]*)</p>\s*(<h1>.*?</h1>)', text[main:], re.S)
        if m:
            crumbs = _crumbs_from(m.group(1))
            listen = '' if glossary else (LISTEN if '<button class="zi-listen"' in text else '')
            repl = ('<header class="zi-chead">\n'
                    f'<p class="zi-crumbs">{crumbs}</p>\n'
                    f'<div class="zi-title-row">{m.group(2)}{listen}</div>\n')
            text = text.replace(m.group(0), repl, 1)
            mark = text.find(repl) + len(repl)
            # Close the head after the chips block when one follows the title.
            chips = re.search(r'<div class="zi-chips">.*?</div>', text[mark:], re.S)
            if chips:
                ce = mark + chips.end()
                text = text[:ce] + '\n</header>' + text[ce:]
            else:
                text = text[:mark] + '</header>\n' + text[mark:]
    # Part pages keep their authored heading but use the shared contents box.
    text = re.sub(r'<nav class="chapter-on-page"([^>]*)>', r'<nav class="zi-onpage"\1>', text)
    # One chapter has an empty, unclosed pagination shell: drop it.
    text = re.sub(r'<nav class="chapter-pagination"[^>]*>\s*(?=<!-- sync:footer -->)', '', text)
    buttons = list(re.finditer(r'<button class="zi-listen".*?</button>', text, re.S))
    for b in reversed(buttons[1:]):
        text = text[:b.start()] + text[b.end():]
    return text


# --- stage: nav5 -----------------------------------------------------------

def _part_titles() -> dict[str, str]:
    data = json.loads((ROOT / "data" / "book.json").read_text(encoding="utf-8"))
    return {p["title"].upper(): p["title"] for p in data["parts"]}


def nav5_head(text: str) -> str:
    """O2 eyebrow casing and O6 reading-chip wording; facts stay untouched."""
    titles = _part_titles()

    def crumb_sub(m: re.Match[str]) -> str:
        def part_sub(pm: re.Match[str]) -> str:
            upper = pm.group(2)
            bare = upper.strip()
            title = titles.get(bare, bare)
            return pm.group(1) + title + (" " if upper.endswith(" ") else "")
        crumb = re.sub(r'(Part\s+[IVX0-9]+\s*·\s*)([A-Z][^/]*)', part_sub, m.group(1))
        return f'<p class="zi-crumbs">{crumb}</p>'

    text = re.sub(r'<p class="zi-crumbs">([^<]*)</p>', crumb_sub, text)
    # Chapters use .zi-chip spans, appendices plain spans inside .zi-chips;
    # rewrite the wording only, keeping every trailing fact ("dip in as needed").
    text = re.sub(r'Reading: about ([\d.]+) h',
                  lambda m: f'About {m.group(1)} h reading', text)
    return text


def main() -> int:
    args = sys.argv[1:]
    check_only = "--check" in args
    stage = next((a for a in args if a in ("frame", "head", "end", "finish", "all")), "all")
    touched: list[str] = []
    for path in targets():
        before = path.read_text(encoding="utf-8")
        after = before
        # GUIDE owns run-the-code.html: only structural frame changes are
        # permitted there (REVIEW-2 flag 1), never its authored heads/prose.
        guide = path.name == "run-the-code.html"
        if stage in ("frame", "all"):
            after = frame(after)
        if stage in ("head", "all") and not guide:
            after = nav5_head(head(after))
        if stage in ("end", "all") and not guide:
            after = end(after)
        if stage in ("finish", "all") and not guide:
            after = finish(after, glossary=path.name == "b-glossary.html")
        if stage == "all":
            after = repair(after)
        if after != before:
            touched.append(str(path.relative_to(ROOT)))
            if not check_only:
                path.write_text(after, encoding="utf-8")
    label = "needs update" if check_only else "updated"
    print(f"shell_v2: {label} {len(touched)} pages ({stage})")
    for name in touched:
        print("  " + name)
    return 1 if check_only and touched else 0


if __name__ == "__main__":
    raise SystemExit(main())
