#!/usr/bin/env python3
"""Quick browser check for one or more chapters, for writers working in parallel.

    node build.mjs --out /tmp/<slug> --only <slug>
    python3 tools/smoke.py /tmp/<slug> <slug> [<slug> ...]

For each chapter, in dark (desktop) and light (phone) themes, it reports:
  - console errors and page errors
  - sideways scrolling of the page, or blocks wider than the text column
  - every playable figure: stepped from start to end in every scene, with an error if a step
    draws nothing or its caption does not change
  - every quick check, prediction, exercise and decision tree: answered, with an error if no
    feedback appears
  - every runnable SQL block: run in the page's own PostgreSQL, with an error if the result is not
    the one the book prints
Exit status 1 when anything is wrong. Needs Python Playwright with Chromium.
"""
import functools, http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

if len(sys.argv) < 3:
    print(__doc__); sys.exit(2)
DIST, SLUGS = sys.argv[1], sys.argv[2:]
# A standalone build carries its own shared/ folder. A site build links the one
# copy at ../shared/, so serve the parent in that case and keep the URL prefix.
DIST = os.path.abspath(DIST)
if os.path.isdir(os.path.join(DIST, 'shared')) or not os.path.isdir(os.path.join(DIST, '..', 'shared')):
    ROOT, PREFIX = DIST, ''
else:
    ROOT, PREFIX = os.path.dirname(DIST), os.path.basename(DIST) + '/'

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
problems = []

def check(page, slug, label):
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    # Ignore local test-server socket resets; they are transport flakes, not
    # errors raised by the page.
    page.on('console', lambda m: errs.append(m.text)
            if m.type == 'error' and 'ERR_CONNECTION_RESET' not in m.text else None)
    page.goto(f'http://127.0.0.1:{port}/{PREFIX}{slug}.html')
    page.wait_for_timeout(400)
    over = page.evaluate("""()=>{const d=document.documentElement,m=document.querySelector('main').getBoundingClientRect(),bad=[];
      // R4/D4: a wide figure shares the prose edges; there is no side panel.
      const prose=document.querySelector('.zi-lede'),pr=prose&&prose.getBoundingClientRect();
      document.querySelectorAll('.chapter > *').forEach(e=>{const r=e.getBoundingClientRect();if(!r.width&&!r.height)return;
        if(e.classList.contains('zi-wide')){if(pr&&(Math.abs(r.left-pr.left)>1||Math.abs(r.right-pr.right)>1))bad.push('wide '+e.tagName.toLowerCase()+'.'+e.className);return}
        if(r.right>m.right+1||r.left<m.left-1)bad.push(e.tagName.toLowerCase()+'.'+e.className)});
      return [d.scrollWidth-d.clientWidth,bad.slice(0,3)]}""")
    if over[0] > 0: problems.append(f'{slug} {label}: page scrolls sideways by {over[0]}px')
    if over[1]: problems.append(f'{slug} {label}: blocks wider than the column: {over[1]}')
    # UI2: the mark-read UI is gone and code gets the shared wrapper/tokens.
    if page.locator('[data-mark-read], .end-read, #read-count').count():
        problems.append(f'{slug} {label}: a removed mark-read control is still present')
    if page.locator('.zi-brand[aria-label="0i — Zero Index, home"]').count() != 1:
        problems.append(f'{slug} {label}: brand is not the 0i link')
    # NAV3: the contract bar and site drawer. The shared palette's behaviour is
    # covered by B-SEARCH's search-check.mjs; here we assert the markup hooks.
    bar = page.locator('.zi-bar[data-zi-bar]')
    if bar.count() != 1:
        problems.append(f'{slug} {label}: the contract top bar is missing')
    else:
        if page.locator('.zi-bar .zi-brand').get_attribute('href') != '../':
            problems.append(f'{slug} {label}: 0i does not point at ../')
        book = page.locator('.zi-bar .zi-bar-book')
        if book.count() != 1 or book.get_attribute('href') != 'index.html' or \
                book.get_attribute('aria-label') != 'SQL and NoSQL — home':
            problems.append(f'{slug} {label}: the book name does not point at this book home')
        search = page.locator('.zi-bar [data-zi-search]')
        if search.count() != 1 or not (search.get_attribute('aria-label') or '').startswith('Search SQL and NoSQL'):
            problems.append(f'{slug} {label}: the search trigger has no accessible name')
        drawer = page.locator('#zi-drawer .zi-drawer-books a')
        if drawer.count() != 5 or drawer.locator('small').all_text_contents() != [
                '43 chapters · 8 projects', '108 chapters', '17 chapters',
                '40 chapters', '24 stages']:
            problems.append(f'{slug} {label}: the drawer books carry wrong counts or kind words')
        # SHELL v3: the only compact "This book" list lives in the ☰ menu.
        blocks = page.locator('.zi-booklinks')
        want = ['Overview', 'Contents', 'How to read this book', 'Glossary', 'Practice']
        if blocks.count() != 1 or \
                blocks.first.locator('a span:last-child').all_text_contents() != want or \
                blocks.first.get_attribute('aria-label') != 'Book menu':
            problems.append(f'{slug} {label}: the menu "This book" list is missing or out of order')
        if page.locator('.zi-shell').count() or page.locator('.zi-side').count() or \
                page.locator('#zi-drawer .zi-menu-sep').count() != 1:
            problems.append(f'{slug} {label}: the menu-only shell or its separator is missing')
        if page.locator('#zi-drawer .zi-side-part').count() == 0 or \
                page.locator('#zi-drawer .zi-side-toc a').count() < 15:
            problems.append(f'{slug} {label}: the drawer does not carry the full contents tree')
        if page.locator('link[href*="search/palette.css"]').count() or \
                page.locator('link[rel="preload"][as="font"]').count() != 2 or \
                page.locator('.zi-totop[href="#top"]').count() or page.locator('#top').count() or \
                page.locator('button.zi-totop').count() != 1:
            problems.append(f'{slug} {label}: the shared head or floating back-to-top is missing')
        if page.locator('main.zi-main#main').count() != 1 or \
                page.locator('.zi-chead .zi-title-row h1').count() != 1:
            problems.append(f'{slug} {label}: the shell v3 menu-only frame is missing')
        if page.locator('.rail, .dock, #progress-bar, #sheet, #scrim').count():
            problems.append(f'{slug} {label}: a removed live readout or dock is still present')
        if page.locator('.zi-foot .zi-foot-brand').count() != 1 or \
                page.locator('.zi-foot .zi-foot-facts').count() != 1 or \
                page.locator('.zi-foot .foot-nav').count():
            problems.append(f'{slug} {label}: the footer is not the shell v2 brand/tagline/facts line')
        if page.locator('#marks-card, #rail-marks, .hl-bar, .hl-pop, .mark-item').count():
            problems.append(f'{slug} {label}: a removed notes or highlight hook is still present')
    if page.locator('script[src="assets/search-index.js"]').count() or \
            not page.locator('script[src="assets/xref-index.js"]').count():
        problems.append(f'{slug} {label}: the page loads the legacy index instead of the xref index')
    if page.locator('article.chapter[data-number="1"]').count() and (
            page.locator('.zi-pager-card[rel="prev"]').get_attribute('href') != 'index.html'):
        problems.append(f'{slug} {label}: chapter 1 has no card back to Contents')
    if page.locator('.zi-pager-card').count() and page.locator('.zi-pager-card > span').count() == 0:
        problems.append(f'{slug} {label}: a pager card has no Previous/Next label')
    if label.startswith('phone') and page.evaluate(
            "()=>document.querySelectorAll('.crumb a').length>0 || (document.querySelector('.zi-crumbs')||{getBoundingClientRect:()=>({height:999})}).getBoundingClientRect().height>=100"):
        problems.append(f'{slug} {label}: the eyebrow is not compact plain text like AI')
    if page.locator('#zi-drawer a[href^="index.html#part-"]').count() == 0:
        problems.append(f'{slug} {label}: the part anchor from the eyebrow is not linked in the menu')
    if page.evaluate("()=>getComputedStyle(document.querySelector('.zi-side-part-name')).overflowWrap !== 'anywhere'"):
        problems.append(f'{slug} {label}: long part names do not sit on their own line')
    # SHELL v3: the shared menu lists every chapter, opens only the current
    # part, marks the current chapter and pins "You are on n / N".
    if page.locator('article.chapter[data-number]').count() and (
            page.locator('#zi-drawer .zi-side-part').count() == 0 or
            page.locator('#zi-drawer .zi-side-part[open]').count() != 1 or
            page.locator('#zi-drawer .zi-side-toc a[aria-current="page"]').count() != 1 or
            not (page.locator('#zi-drawer .zi-side-pos').text_content() or '').startswith('You are on ')):
        problems.append(f'{slug} {label}: the menu has no full tree, current chapter or position')
    if page.locator('article.chapter[data-number]').count() and page.locator('.zi-onpage ol li a').count() < 3:
        problems.append(f'{slug} {label}: the shell v2 On this page box is missing')
    codes = page.locator('.zi-code')
    if codes.count() and page.locator('.zi-code .zi-code-copy').count() != codes.count():
        problems.append(f'{slug} {label}: a code block has no Copy button')
    if page.locator('.zi-code .c, .zi-code .k, .zi-code .s, .zi-code .m, .zi-code .t').count() and \
            page.locator('.zi-code [class*="tok-"]').count() == 0:
        problems.append(f'{slug} {label}: highlighted code has no tok-* classes')
    figs = page.locator('figure[data-player]')
    for i in range(figs.count()):
        f = figs.nth(i); fid = f.get_attribute('id')
        f.scroll_into_view_if_needed()
        if f.locator('.zi-hud [data-zi-step-label]').count() == 0:
            problems.append(f'{slug} {label}: {fid} has no HUD step chip')
        segs = f.locator('.player .seg button')
        scenes = max(1, segs.count())
        for s in range(scenes):
            if segs.count(): segs.nth(s).click()
            # UI2 fix round 2: the dots are Start plus one dot per authored
            # step, and EVERY accessible name uses the ACTIVE scene's N (the
            # range max and HUD agree). Shorter scenes hide trailing dots;
            # those hidden dots are renamed to the active N too.
            shown = int(f.locator('.player input[type=range]').get_attribute('max'))
            dots = f.locator('.zi-stepper .zi-step-dot:not([hidden])')
            names = [dots.nth(i).get_attribute('aria-label') for i in range(dots.count())]
            wanted = ['Start — overview of all steps'] + [f'Step {i} of {shown}' for i in range(1, shown + 1)]
            if names != wanted:
                problems.append(f'{slug} {label}: {fid} scene {s+1} dot labels do not match the steps: {names}')
            nxt = f.locator('.player button[aria-label="Next step"]')
            seen = set(); n = 0
            while not nxt.is_disabled() and n < 60:
                nxt.click(); n += 1
                say = f.locator('.player .say').inner_text()
                if say in seen: problems.append(f'{slug} {label}: {fid} scene {s+1} step {n} repeats its caption')
                seen.add(say)
                if f.locator('svg.dg .is-now').count() == 0: problems.append(f'{slug} {label}: {fid} scene {s+1} step {n} draws nothing')
            if n == 0: problems.append(f'{slug} {label}: {fid} has no steps')
    for sel in ['.mcq', '.exercise']:
        qs = page.locator(sel)
        for i in range(qs.count()):
            q = qs.nth(i); q.scroll_into_view_if_needed()
            q.locator('.mcq-opt').first.click()
            if sel == '.mcq' and not q.locator('.mcq-fb').is_visible(): problems.append(f'{slug} {label}: question {i+1} shows no feedback')
            if sel == '.exercise' and not q.locator('.ex-analysis').is_visible(): problems.append(f'{slug} {label}: exercise {i+1} analysis did not open')
    trees = page.locator('.dtree')
    for i in range(trees.count()):
        t = trees.nth(i)
        for _ in range(8):
            if t.locator('.dt-result').count(): break
            b = t.locator('.dt-opts .mcq-opt')
            if not b.count(): problems.append(f'{slug} {label}: decision tree {i+1} dead end'); break
            b.first.click()
        if not t.locator('.dt-result').count(): problems.append(f'{slug} {label}: decision tree {i+1} never reaches a result')
    # Runnable SQL (desktop pass only): press Run on every box, in page order, and compare what the
    # reader's PostgreSQL returns with the result the book printed at build time.
    if label.startswith('desktop'):
        boxes = page.locator('.code.sqlrun')
        cells = "el => { const q = el.querySelector('.qr'); if (!q) return null; const t = q.querySelector('table'); if (t) return [...t.querySelectorAll('tr')].map(r => [...r.children].filter(c => !c.classList.contains('qr-fill')).map(c => c.textContent).join('\\u241f')).join('\\n'); const m = q.querySelector('.qr-msg'); if (m) return m.textContent; return q.querySelector('.qr-count').textContent.split(' \\u00b7 ')[0]; }"
        for i in range(boxes.count()):
            bx = boxes.nth(i)
            book = bx.evaluate(cells)
            bx.scroll_into_view_if_needed()
            bx.locator('.run-btn').click()
            try:
                bx.locator('.qr.is-yours').wait_for(timeout=120000)
            except Exception:
                note = bx.locator('.run-note').inner_text() if bx.locator('.run-note').count() else ''
                problems.append(f'{slug} {label}: runnable query {i+1} did not finish ({note[:120]})'); break
            mine = bx.evaluate(cells)
            # The book may print only the first rows (data-max); the reader's run shows more.
            if book is not None and mine is not None and '\u241f' in book: mine = '\n'.join(mine.split('\n')[:len(book.split('\n'))])
            if book is not None and book != mine:
                problems.append(f'{slug} {label}: runnable query {i+1} gives a different result in the browser than in the book.\n      book: {book[:200]!r}\n      page: {mine[:200]!r}')
    for e in errs: problems.append(f'{slug} {label}: console: {e[:160]}')

with sync_playwright() as p:
    b = p.chromium.launch()
    for slug in SLUGS:
        for label, vp, theme in [('desktop dark', {'width': 1360, 'height': 900}, 'dark'), ('phone light', {'width': 390, 'height': 844}, 'light')]:
            ctx = b.new_context(viewport=vp)
            ctx.add_init_script(f"try{{localStorage.setItem('book-theme','{theme}')}}catch(e){{}}")
            check(ctx.new_page(), slug, label)
            ctx.close()
    b.close()
srv.shutdown()
print('\n'.join(problems) if problems else f'OK: {", ".join(SLUGS)}')
sys.exit(1 if problems else 0)
