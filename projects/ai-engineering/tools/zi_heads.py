#!/usr/bin/env python3
"""Add the shared Field Notebook layer to the AI Engineering page heads.

Page heads are not sync regions (only the marked regions are), so they cannot be
updated by ``make sync``. Run this once after a layout change; it is safe to run
again. It edits:

* ``tools/templates/page.html`` (the source for future pages), and
* every published page: ``index.html``, ``map.html``, ``capstone.html``,
  ``run-the-code.html`` and the pages under ``chapters/``, ``parts/``,
  ``appendix/`` and ``projects/``.

For each file it

* sets ``data-book``, ``data-zi-book`` and ``data-theme-store`` on <html>, plus
  ``data-zi-root`` (``../`` on book-root pages, ``../../`` on chapters), which
  the NAV3 shared bar and palette read;
* links fonts.css, tokens.css, base.css and components.css, preloads the two
  400-weight fonts, and defers zi.js and palette.js (palette.css is injected by
  palette.js on first open), before ``assets/css/book.css``.

The existing ``aieb:v1`` theme bootstrap script is left untouched: it still
sets the theme before first paint. zi.js takes over the toggle afterwards and
writes the theme back into ``aieb:v1`` (see ``data-theme-store``).
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLISHED = ("index.html", "map.html", "capstone.html", "run-the-code.html")
FOLDERS = ("chapters", "parts", "appendix", "projects")

FONT_LINK = re.compile(
    r'<link rel="stylesheet" href="(?P<prefix>[^"]*)\.\./shared/fonts\.css">'
)
HTML_OPEN = re.compile(r"<html\b(?P<attrs>[^>]*)>")


def targets() -> list[Path]:
    files = [ROOT / "tools" / "templates" / "page.html"]
    files.extend(ROOT / name for name in PUBLISHED)
    for folder in FOLDERS:
        files.extend(sorted((ROOT / folder).glob("*.html")))
    return [p for p in files if p.is_file()]


def update(text: str) -> tuple[str, bool]:
    changed = False
    # The font link is the one head line present in every generation of these
    # pages. Its prefix is exactly the shared-asset prefix: "" on the template
    # (where it is a Template placeholder), "../" on book-root pages and
    # "../../" on chapters. The search palette lives beside those assets.
    font = FONT_LINK.search(text)
    prefix = font.group("prefix") if font else ""

    def html_sub(match: re.Match[str]) -> str:
        nonlocal changed
        attrs = match.group("attrs")
        additions = ""
        wanted = (
            ("data-book", "ai-engineering"),
            ("data-theme-store", "aieb"),
            ("data-theme-write", "external"),
            # NAV3: the shared bar and palette read these two from <html>.
            ("data-zi-book", "ai-engineering"),
            ("data-zi-root", prefix + "../"),
        )
        for name, value in wanted:
            if f"{name}=" not in attrs:
                additions += f' {name}="{value}"'
        if additions:
            changed = True
        return f"<html{attrs}{additions}>"

    text = HTML_OPEN.sub(html_sub, text, count=1)

    if "../shared/tokens.css" not in text:
        def link_sub(match: re.Match[str]) -> str:
            nonlocal changed
            changed = True
            old_prefix = match.group("prefix")
            lines = [
                f'<link rel="stylesheet" href="{old_prefix}../shared/fonts.css">',
                f'<link rel="stylesheet" href="{old_prefix}../shared/tokens.css">',
                f'<link rel="stylesheet" href="{old_prefix}../shared/base.css">',
                f'<link rel="stylesheet" href="{old_prefix}../shared/components.css">',
                f'<script src="{old_prefix}../shared/zi.js" defer></script>',
            ]
            return "\n".join(lines)

        text = FONT_LINK.sub(link_sub, text, count=1)

    # CONTRACTS-3 S4: palette.js injects palette.css on first open, so the
    # stylesheet must not render-block every page. Keep the deferred script.
    text, n = re.subn(r'\n?<link rel="stylesheet" href="[^"]*shared/search/palette\.css">',
                      "", text, count=1)
    changed = changed or bool(n)
    if "shared/search/palette.js" not in text and font:
        zi_script = re.compile(r'(<script src="[^"]*shared/zi\.js" defer></script>)')
        insertion = f'\n<script src="{prefix}../shared/search/palette.js" defer></script>'
        text, n = zi_script.subn(lambda m: m.group(1) + insertion, text, count=1)
        changed = changed or bool(n)

    # CONTRACTS-3 S9: preload the two 400-weight fonts that swap on first paint.
    if "atkinson-hyperlegible-latin-400-normal.woff2" not in text and font:
        fonts_css = re.compile(r'(<link rel="stylesheet" href="[^"]*shared/fonts\.css">)')
        names = ("atkinson-hyperlegible-latin-400-normal.woff2",
                 "jetbrains-mono-latin-400-normal.woff2")
        preloads = "\n".join(
            f'<link rel="preload" as="font" type="font/woff2" crossorigin '
            f'href="{prefix}../shared/fonts/{name}">' for name in names)
        text, n = fonts_css.subn(lambda m: preloads + "\n" + m.group(1), text, count=1)
        changed = changed or bool(n)
    return text, changed


def main() -> int:
    check_only = "--check" in sys.argv[1:]
    needed: list[str] = []
    for path in targets():
        before = path.read_text(encoding="utf-8")
        after, changed = update(before)
        if changed:
            needed.append(str(path.relative_to(ROOT)))
            if not check_only:
                path.write_text(after, encoding="utf-8")
    if check_only:
        if needed:
            print("zi_heads: needs update:")
            for name in needed:
                print("  " + name)
            return 1
        print(f"zi_heads: all {len(targets())} heads up to date")
        return 0
    print(f"zi_heads: updated {len(needed)} of {len(targets())} heads")
    for name in needed:
        print("  " + name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
