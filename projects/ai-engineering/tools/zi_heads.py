#!/usr/bin/env python3
"""Keep the AI Engineering page heads in step with the shared shell.

Page heads are not sync regions (only the marked regions are), so they cannot be
updated by ``make sync``. Run this after a head change; it is safe to run again.
It edits:

* ``tools/templates/page.html`` (the source for future pages), and
* every published page: ``index.html``, ``about.html``, ``map.html``,
  ``capstone.html``, ``run-the-code.html`` and the pages under ``chapters/``,
  ``parts/``, ``appendix/`` and ``projects/``.

For each file it

* sets ``data-book``, ``data-zi-book``, ``data-theme-url`` and
  ``data-theme-store`` on <html>, plus ``data-zi-root`` (``../`` on book-root
  pages, ``../../`` on chapters), which the NAV3 shared bar and palette read.
  ``data-theme-write`` is obsolete and removed;
* pastes the one shared NAV6 theme snippet (SHELL.md §Theme) immediately after
  the viewport meta and before every stylesheet, replacing the old local
  ``aieb:v1`` bootstrap. Nothing writes ``aieb:v1`` any more;
* links fonts.css, tokens.css, base.css and components.css, preloads the two
  400-weight fonts, and defers zi.js and palette.js (palette.css is injected by
  palette.js on first open), before ``assets/css/book.css``.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLISHED = ("index.html", "about.html", "map.html", "capstone.html", "run-the-code.html")
FOLDERS = ("chapters", "parts", "appendix", "projects")

# The one start-up snippet from shared/SHELL.md §Theme. Byte-for-byte the same
# string every page uses; source order: ?theme= (AI), book-theme, legacy
# aieb:v1 (copied into book-theme once), then the system preference.
THEME_SNIPPET = (
    '<script>(function(){var d=document.documentElement,t=null,'
    'm=/[?&]theme=(light|dark)(?:&|$)/.exec(location.search);'
    "if(d.getAttribute('data-theme-url')==='1'&&m)t=m[1];"
    "if(t!=='light'&&t!=='dark'){try{t=localStorage.getItem('book-theme')}catch(e){}}"
    "if(t!=='light'&&t!=='dark'&&d.getAttribute('data-theme-store')==='aieb')"
    "{try{var s=JSON.parse(localStorage.getItem('aieb:v1')||'{}');"
    "if(s&&(s.theme==='light'||s.theme==='dark')){t=s.theme;"
    "try{localStorage.setItem('book-theme',t)}catch(e){}}}catch(e){}}"
    "if(t==='light'||t==='dark')d.setAttribute('data-theme',t)})();</script>"
)
# string.Template (tools/templates/page.html) needs a doubled dollar sign in
# the regex; the published pages carry the snippet verbatim.
TEMPLATE_SNIPPET = THEME_SNIPPET.replace("$", "$$")

OLD_THEME_SCRIPT = re.compile(
    r'\n?<script>\s*\(function\(\)\{try\{var s=JSON\.parse\(localStorage\.getItem\("aieb:v1"\).*?</script>',
    re.S,
)
VIEWPORT = re.compile(r'(<meta name="viewport"[^>]*>\n)')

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
            # NAV6 R1: ?theme= is a preview on AI pages; the legacy state is a
            # read-once fallback. Neither is written to any more.
            ("data-theme-url", "1"),
            ("data-theme-store", "aieb"),
            # NAV3: the shared bar and palette read these two from <html>.
            ("data-zi-book", "ai-engineering"),
            ("data-zi-root", prefix + "../"),
        )
        for name, value in wanted:
            if f"{name}=" not in attrs:
                additions += f' {name}="{value}"'
        obsolete = re.sub(r'\s+data-theme-write="[^"]*"', "", attrs)
        if obsolete != attrs:
            changed = True
            attrs = obsolete
        if additions:
            changed = True
        return f"<html{attrs}{additions}>"

    text = HTML_OPEN.sub(html_sub, text, count=1)

    # R1: retire the local bootstrap and paste the one shared snippet before
    # the first stylesheet, so the theme is settled before CSS paints.
    old, n_old = OLD_THEME_SCRIPT.subn("", text, count=1)
    if n_old:
        changed = True
        text = old
    if THEME_SNIPPET not in text and TEMPLATE_SNIPPET not in text:
        snippet = TEMPLATE_SNIPPET if "$title" in text else THEME_SNIPPET
        text, n = VIEWPORT.subn(lambda m: m.group(1) + snippet + "\n", text, count=1)
        changed = changed or bool(n)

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
