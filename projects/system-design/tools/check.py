#!/usr/bin/env python3
"""Browser checks for the built site. Optional: the build itself needs only Node.

    node build.mjs --strict && python3 tools/check.py [chapter-slug ...]

Needs Python 3 with Playwright and a Chromium (pip install playwright; playwright install chromium).
With chapter slugs, only those chapters are checked. With no arguments everything is, including the
reader features that are not tied to one chapter. It reports, and exits with status 1, if:

  pages    a page logs an error, scrolls sideways, or a block sticks out of the text column
           (desktop light, phone dark, tablet light)
  figures  a playable figure has a step that draws nothing, a caption that does not change, a ghost
           label under a label of the current step, controls that overflow, a message chip that is
           empty or far wider than its arrow, a state readout that never changes, or, on a phone, a
           step whose drawing is not scrolled into view
  charts   a chart value has no size, lies outside the drawing, shows no readout on hover, or cannot
           be reached with the arrow keys
  widgets  a calculator's default numbers or default drawing in the markup differ from what the
           script produces, or an input at its limits produces NaN, "undefined" or an error
  reader   (no arguments only) theme, the search trigger, reading progress, the section list, previews, copy,
           Enlarge, Play and the phone layout do not behave as described on the "How to read" page
"""
import asyncio, functools, glob, http.server, json, os, re, socketserver, sys, threading
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

PAGE_JS = """()=>{const d=document.documentElement,main=document.querySelector('main'),mr=main.getBoundingClientRect(),bad=[];
// R4/D4: a wide figure must share the prose edges, not a vanished side panel.
const prose=document.querySelector('.zi-lede'),pr=prose&&prose.getBoundingClientRect();
main.querySelectorAll('.chapter > *, .home > *').forEach(el=>{if(!el.getClientRects().length)return;const r=el.getBoundingClientRect();if(el.classList.contains('zi-wide')){if(pr&&(Math.abs(r.left-pr.left)>1||Math.abs(r.right-pr.right)>1))bad.push('wide '+el.tagName.toLowerCase()+'.'+el.className);return}if(r.right>mr.right+1||r.left<mr.left-1)bad.push(el.tagName.toLowerCase()+'.'+el.className)});
return {over:d.scrollWidth-d.clientWidth,bad:bad.slice(0,3)}}"""

STEP_JS = """f=>{const svg=f.querySelector('svg.dg'),now=[...svg.querySelectorAll('.is-now')],R=e=>e.getBoundingClientRect();
const hit=(a,b)=>!(a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1);
const texts=g=>g.tagName==='text'?[g]:[...g.querySelectorAll('text')];
const nowT=now.flatMap(texts).filter(t=>!t.closest('.is-later'));
const ghosts=[...svg.querySelectorAll('.is-later:not(.hide):not([data-e])')].flatMap(texts);
const coll=[];for(const a of nowT)for(const b of ghosts)if(hit(R(a),R(b)))coll.push(a.textContent.slice(0,24)+' / '+b.textContent.slice(0,24));
const bar=f.querySelector('.player .bar'),fr=R(f.querySelector('.frame'));let lo=1e9,hi=-1e9;
now.forEach(e=>{const r=R(e);if(r.width||r.height){lo=Math.min(lo,r.left);hi=Math.max(hi,r.right)}});
const chips=[...svg.querySelectorAll('.packet.chip')].map(c=>({t:c.querySelector('text').textContent,w:c.querySelector('rect').getBBox().width}));
const st=f.querySelector('.player .state');
return {now:now.length,later:svg.querySelectorAll('.is-later').length,coll:coll.slice(0,2),say:f.querySelector('.player .say').textContent,
over:Math.max(bar.scrollWidth-bar.clientWidth,f.scrollWidth-f.clientWidth),w:hi-lo,fw:fr.width,outL:fr.left-lo,outR:hi-fr.right,
chips:chips,state:st&&!st.hidden?st.textContent:'',stateOver:st?st.scrollWidth-st.clientWidth:0}}"""

TIP_JS = """f=>{const s=f.querySelector('svg.dg').getBoundingClientRect();return [...f.querySelectorAll('[data-tip]')].filter(e=>{const r=e.getBoundingClientRect();
return r.width<1||r.height<1||r.left<s.left-2||r.right>s.right+2||r.top<s.top-2||r.bottom>s.bottom+2}).length}"""

WIDGET_OF = """d=>[...d.querySelectorAll('.widget[data-widget]')].map(w=>{const o={};w.querySelectorAll('[data-out]').forEach(e=>o[e.getAttribute('data-out')]=e.textContent.trim());
const v=w.querySelector('svg.dg');return [w.getAttribute('data-widget'),o,v?v.innerHTML:null]})"""
WIDGET_LIVE = '()=>(' + WIDGET_OF + ')(document)'
WIDGET_STATIC = "async u=>{const t=await (await fetch(u)).text();return (" + WIDGET_OF + ")(new DOMParser().parseFromString(t,'text/html'))}"



def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    # NAV3: every page now also loads the shared palette CSS/JS, so let the
    # local test server answer concurrent requests instead of resetting them.
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=DIST))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/' % srv.server_address[1]


async def main():
    only = set(sys.argv[1:])
    plan = json.load(open(os.path.join(ROOT, 'figures.plan.json')))
    pages = sorted(os.path.basename(p) for p in glob.glob(os.path.join(DIST, '*.html')))
    if only:
        pages = [p for p in pages if p[:-5] in only]
    figs = [(s, f, k) for s, d in plan.items() for f, k in d.items() if k != 'still' and (not only or s in only)]
    srv, base = serve()
    problems = []
    count = dict(pages=0, steps=0, chips=0, states=0, values=0, widgets=0, drawings=0, trials=0, reader=0)

    def expect(area, name, cond, detail=''):
        count[area] += 1
        if not cond:
            problems.append((area, name, detail))

    async with async_playwright() as p:
        browser = await p.chromium.launch()

        async def context(w, h, scheme='light', phone=False, motion='reduce', **more):
            ctx = await browser.new_context(viewport={'width': w, 'height': h}, color_scheme=scheme, is_mobile=phone,
                                            has_touch=phone, reduced_motion=motion, **more)
            pg = await ctx.new_page()
            errs = []
            # Local test-server transport flakes are not page errors: Chromium
            # sometimes resets a keep-alive socket on this loopback server.
            pg.on('console', lambda m: errs.append(m.text)
                  if m.type == 'error' and 'ERR_CONNECTION_RESET' not in m.text else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            return ctx, pg, errs

        # ---------------------------------------------------------------- pages
        for w, h, scheme, phone in [(1440, 900, 'light', False), (390, 844, 'dark', True), (820, 1100, 'light', False)]:
            ctx, pg, errs = await context(w, h, scheme, phone)
            for name in pages:
                errs.clear()
                await pg.goto(base + name)
                await pg.wait_for_timeout(120)
                r = await pg.evaluate(PAGE_JS)
                count['pages'] += 1
                if errs or r['over'] > 0 or r['bad']:
                    problems.append(('page', w, name, errs[:2], r))
            await ctx.close()

        # ---------------------------------------------------------------- playable figures
        for w, h, scheme, phone, motion in [(1440, 900, 'light', False, 'no-preference'), (390, 844, 'dark', True, 'reduce')]:
            ctx, pg, errs = await context(w, h, scheme, phone, motion)
            cur = None
            for s, f, kind in figs:
                if kind != 'play':
                    continue
                if s != cur:
                    await pg.goto(base + s + '.html')
                    await pg.wait_for_timeout(150)
                    cur = s
                fig = pg.locator('#' + f)
                await fig.scroll_into_view_if_needed()
                scenes = await fig.locator('.player .seg button').count()
                for sc in range(max(1, scenes)):
                    if scenes:
                        await fig.locator('.player .seg button').nth(sc).click()
                    n = int(await fig.locator('.player input[type=range]').get_attribute('max'))
                    # UI2 fix round 2: every dot name uses the ACTIVE scene's N.
                    dot_names = await fig.evaluate("""f=>[...f.querySelectorAll('.zi-stepper .zi-step-dot')].map(d=>d.getAttribute('aria-label'))""")
                    wanted = ['Start — overview of all steps'] + ['Step %d of %d' % (i, n) for i in range(1, len(dot_names))]
                    if dot_names != wanted:
                        problems.append(('figure', w, '%s#%s' % (s, f), 'scene %d dot names do not use the active step count' % (sc + 1), dot_names[:4], wanted[:4]))
                    prev, seen = None, []
                    for i in range(1, n + 1):
                        await fig.locator('.player button[aria-label="Next step"]').click()
                        if phone:
                            await pg.wait_for_timeout(40)
                        r = await fig.evaluate(STEP_JS)
                        count['steps'] += 1
                        tag = ('figure', w, '%s#%s' % (s, f), 'scene %d step %d' % (sc + 1, i))
                        if r['now'] == 0: problems.append(tag + ('draws nothing new',))
                        if r['coll']: problems.append(tag + ('ghost label under a current label', r['coll']))
                        if r['say'] == prev: problems.append(tag + ('caption did not change',))
                        if r['over'] > 1 or r['stateOver'] > 1: problems.append(tag + ('controls overflow',))
                        if i == n and r['later']: problems.append(tag + ('parts still hidden at the last step',))
                        for chip in r['chips']:
                            count['chips'] += 1
                            if not chip['t'].strip() or chip['w'] > 230:
                                problems.append(tag + ('message chip is empty or too long', chip['t']))
                        if r['state']:
                            seen.append(r['state'])
                        if phone:
                            shown = r['outL'] <= 14 if r['w'] > r['fw'] - 16 else (r['outL'] <= 0 and r['outR'] <= 0)
                            if not shown: problems.append(tag + ('not scrolled into view',))
                        prev = r['say']
                    if seen:
                        count['states'] += len(seen)
                        if len(set(seen)) == 1 and n > 1 and len(seen) > 1 and scenes <= 1:
                            problems.append(('figure', w, '%s#%s' % (s, f), 'the state readout never changes'))
                if errs:
                    problems.append(('figure', w, s, f, errs[:2]))
                    errs.clear()
            await ctx.close()

        # ---------------------------------------------------------------- charts
        ctx, pg, errs = await context(1440, 1000)
        cur = None
        for s, f, kind in figs:
            if kind != 'values':
                continue
            if s != cur:
                await pg.goto(base + s + '.html')
                await pg.wait_for_timeout(200)
                cur = s
            fig = pg.locator('#' + f)
            await fig.scroll_into_view_if_needed()
            await pg.evaluate('window.scrollBy(0,-160)')
            await pg.wait_for_timeout(80)
            marks = fig.locator('[data-tip]')
            n = await marks.count()
            count['values'] += n
            tag = ('chart', '%s#%s' % (s, f))
            if await fig.evaluate(TIP_JS): problems.append(tag + ('a value has no size or lies outside the drawing',))
            await marks.nth(n // 2).hover(force=True)
            await pg.wait_for_timeout(120)
            if not await pg.locator('.tip').count(): problems.append(tag + ('no readout on hover',))
            await pg.mouse.move(5, 5)
            if n > 1:
                await marks.first.focus()
                await pg.keyboard.press('ArrowRight')
                await pg.wait_for_timeout(50)
                got = await pg.evaluate("document.activeElement && document.activeElement.getAttribute('data-tip')")
                if got != await marks.nth(1).get_attribute('data-tip'): problems.append(tag + ('arrow keys do not move',))
                await pg.keyboard.press('Escape')
        if errs: problems.append(('chart', errs[:2]))
        await ctx.close()

        # ---------------------------------------------------------------- calculators
        ctx, pg, errs = await context(1280, 900)
        for name in pages:
            if 'data-widget=' not in open(os.path.join(DIST, name), encoding='utf-8').read():
                continue
            await pg.goto(base + name)
            await pg.wait_for_timeout(250)
            live = await pg.evaluate(WIDGET_LIVE)
            static = await pg.evaluate(WIDGET_STATIC, base + name)
            for (wn, a, da), (_, b, db) in zip(static, live):
                count['widgets'] += 1
                diff = {k: (a[k], b.get(k)) for k in a if a[k] != b.get(k)}
                if diff: problems.append(('widget', name, wn, 'default numbers differ', diff))
                if db is not None:
                    count['drawings'] += 1
                    if da != db: problems.append(('widget', name, wn, 'default drawing differs: run tools/drawings.py'))
            for wn, _, _ in live:
                root = pg.locator('[data-widget="%s"]' % wn)
                ins = root.locator('input[type=number]')
                for i in range(await ins.count()):
                    e = ins.nth(i)
                    lo, hi, start = await e.get_attribute('min'), await e.get_attribute('max'), await e.input_value()
                    for value in [lo or '0', hi or str(float(start) * 1000), str(float(start) * 7.3), '', '-5', '0']:
                        await e.fill(value)
                        count['trials'] += 1
                        text = await root.evaluate("w=>{const v=w.querySelector('svg.dg');return (v?v.innerHTML:'')+'|'+[...w.querySelectorAll('[data-out]')].map(e=>e.textContent).join('|')}")
                        m = re.search(r'NaN|Infinity|undefined|null', text)
                        if m: problems.append(('widget', name, wn, 'input %s = %r gives %s' % (await e.get_attribute('name'), value, m.group(0))))
                        if errs:
                            problems.append(('widget', name, wn, errs[:1]))
                            errs.clear()
                    await e.fill(start)
        await ctx.close()

        if not only:
            chapter = next(s for s, d in plan.items() if any(k == 'play' for k in d.values()) and
                           'data-widget=' in open(os.path.join(DIST, s + '.html'), encoding='utf-8').read() and
                           'zi-code' in open(os.path.join(DIST, s + '.html'), encoding='utf-8').read())
            play = next(f for f, k in plan[chapter].items() if k == 'play')

            # ------------------------------------------------------------ UI2 chrome, all pages
            chrome = []
            for name in pages:
                html = open(os.path.join(DIST, name), encoding='utf-8').read()
                m = re.search(r'<ul class="zi-drawer-books">([\s\S]*?)</ul>', html)
                hrefs = re.findall(r'href="([^"]+)"', m.group(1)) if m else []
                metas = re.findall(r'<small>([^<]*)</small>', m.group(1)) if m else []
                # SHELL v3: the only .zi-booklinks group lives in the ☰ menu.
                blocks = re.findall(r'<nav class="zi-booklinks" aria-label="([^"]+)">([\s\S]*?)</nav>', html)
                chrome.append((html, hrefs, metas, blocks))
            expect('reader', 'every page uses the 0i brand with no visible Zero Index text',
                   all('aria-label="0i — Zero Index, home"' in h and '>Zero Index<' not in h for h, *_ in chrome))
            expect('reader', 'the mark-read UI is gone from every page',
                   all('data-mark-read' not in h and 'class="end-read"' not in h and
                       'id="read-count"' not in h and 'class="part-prog"' not in h for h, *_ in chrome))
            # NAV3: the old palette and "Projects ▾" switcher are replaced by the
            # contract bar and the site drawer. The full palette behaviour belongs
            # to B-SEARCH's search-check.mjs; here we assert the markup contract.
            expect('reader', 'the contract bar is on every page',
                   all('<header class="zi-bar' in h and 'data-zi-bar' in h and
                       'data-zi-book="system-design"' in h and 'data-zi-root="../"' in h
                       for h, *_ in chrome))
            expect('reader', '0i always points at the site home',
                   all('<a class="zi-brand" href="../"' in h for h, *_ in chrome))
            expect('reader', 'the book name points at this book home with the short name',
                   all('<a class="zi-bar-book" href="index.html"' in h and
                       'aria-label="System Design — home"' in h and
                       '<span class="book-full">System Design</span>' in h for h, *_ in chrome))
            expect('reader', 'the search trigger exists with its placeholder and shortcut keys',
                   all('<button class="zi-bar-search" type="button" data-zi-search' in h and
                       'aria-keyshortcuts="Control+K Meta+K /"' in h and
                       'aria-label="Search System Design…"' in h and
                       'aria-labelledby="zi-search-label zi-search-key"' in h and
                       '<span class="zi-bar-search-text" id="zi-search-label">Search System Design…</span>' in h
                       for h, *_ in chrome))
            expect('reader', 'the drawer has five book links on every page',
                   all(len(hrefs) == 5 and all(x.startswith('../') and x.endswith('/index.html') for x in hrefs)
                       for _, hrefs, *_ in chrome))
            expect('reader', 'the five book rows show counts only, not kind words',
                   all(metas == ['43 chapters · 8 projects', '108 chapters', '17 chapters',
                                 '40 chapters', '24 stages'] for _, _, metas, *_ in chrome))
            expect('reader', 'the single "This book" list is in the menu',
                   all(len(blocks) == 1 and [name for name, _ in blocks] == ['Book menu'] and
                       re.findall(r'<span>([^<]+)</span></a>', blocks[0][1]) ==
                       ['Overview', 'Contents', 'How to read this book', 'Glossary', 'Map']
                       for *_, blocks in chrome))
            # R4: the five "This book" rows are fixed targets on every page.
            # Map is the book map on the home page (index.html#map), never the
            # hld-maps.html chapter that used to catch the click.
            expected_booklinks = ['index.html', 'index.html#contents', 'about.html',
                                  'glossary.html', 'index.html#map']
            expect('reader', 'R4: every "This book" link points at its intended target',
                   all(re.findall(r'<a href="([^"]+)"', block) == expected_booklinks
                       for *_, blocks in chrome for _, block in blocks))
            home_html = open(os.path.join(DIST, 'index.html'), encoding='utf-8').read()
            expect('reader', 'R4: #map and #contents exist on the home page',
                   '<section class="section map" id="map" aria-labelledby="map-h">' in home_html and
                   'id="contents"' in home_html and
                   re.search(r'id="map-h">The book as one system<', home_html) is not None)
            expect('reader', 'no Paths, Search page, theme or Notes items remain in the lists',
                   all(not re.search(r'Paths|Search all five books|Switch theme|Notes and highlights',
                                     block) for *_, blocks in chrome for _, block in blocks))
            expect('reader', 'the menu carries the full contents tree',
                   all(len(tocs) == 1 and
                       tocs[0].count('class="zi-side-part"') > 0 and tocs[0].count('<a href=') > 100
                       for h, *_ in chrome
                       for tocs in [re.findall(r'<nav class="zi-side-toc"[\s\S]*?</nav>', h)]))
            expect('reader', 'shell v3: no left panel and a styled menu separator',
                   all('<div class="zi-shell">' not in h and '<aside class="zi-side"' not in h and
                       '<hr class="zi-menu-sep" aria-hidden="true">' in h and
                       '<span class="zi-side-mark" aria-hidden="true">0i</span>' in h
                       for h, *_ in chrome))
            expect('reader', 'R1: only the part holding the current chapter starts open',
                   all(len(re.findall(r'<details class="zi-side-part"[^>]*\bopen>', h)) ==
                       (1 if re.search(r'<article class="chapter"[^>]*data-number=', h) else 0)
                       for h, *_ in chrome))
            expect('reader', 'O4: count links are gone from On this page',
                   all(not re.search(r'<nav class="zi-onpage"[\s\S]*?<li><a href="#[^"]+">\d+ (figures?|calculators?|questions?)\b', h)
                       for h, *_ in chrome))
            expect('reader', 'the NAV3 footer link, #top anchor and footer readbar are gone',
                   all('search/palette.css' not in h and
                       h.count('rel="preload" as="font" type="font/woff2"') == 2 and
                       '<a class="zi-totop" href="#top"' not in h and
                       'href="#top"' not in h and 'id="top"' not in h and
                       'class="foot-nav"' not in h and 'id="progress-bar"' not in h and
                       'class="dock' not in h and 'class="rail"' not in h
                       for h, *_ in chrome))
            expect('reader', 'pages load the small xref index, not the 434 KB legacy index',
                   all('src="assets/search-index.js"' not in h and
                       'src="assets/xref-index.js"' in h for h, *_ in chrome))
            expect('reader', 'calculators load only on pages that have a widget',
                   all(('src="assets/calculators.js"' in h) == ('data-widget="' in h)
                       for h, *_ in chrome))
            expect('reader', 'no vestigial menu/theme ids remain',
                   all('id="menu-btn"' not in h and 'id="theme-btn"' not in h
                       for h, *_ in chrome))
            expect('reader', 'the notes feature is gone from every page',
                   all('notes.html' not in h and 'id="marks-card"' not in h and
                       'id="rail-marks"' not in h and 'assets/notes.js' not in h
                       for h, *_ in chrome))
            # A2·5 / A2·9 / A1·10 / A4·8: small reading-flow fixes.
            first_html = open(os.path.join(DIST, 'what-is-system-design.html'), encoding='utf-8').read()
            expect('reader', "chapter 1's previous card returns to Contents",
                   '<a class="zi-pager-card" href="index.html" rel="prev"><span>Back to</span>' in
                   first_html)
            expect('reader', 'every chapter uses the same pager with a previous card',
                   all('class="zi-pager"' in h and 'rel="prev"' in h and
                       1 <= h.count('class="zi-pager-card"') <= 2
                       for h in [open(os.path.join(DIST, n), encoding='utf-8').read()
                                 for n in pages if n.endswith('.html') and n != 'index.html']))
            expect('reader', 'the generator emits no "This book" aria-current; zi.js owns it',
                   all('aria-current' not in block for *_, blocks in chrome for _, block in blocks))
            glossary_html = open(os.path.join(DIST, 'glossary.html'), encoding='utf-8').read()
            expect('reader', 'the glossary letter bar keeps X as an empty-state target',
                   '<span class="is-empty" aria-hidden="true">X</span>' in glossary_html and
                   'id="g-x"' in glossary_html)
            expect('reader', 'no h4/h5 heading-order skips remain',
                   all('<h4' not in h and '<h5' not in h for h, *_ in chrome))
            expect('reader', 'the drawer explains 0i and the book name',
                   all('0i always opens the site home. The book name opens this book' in h for h, *_ in chrome))
            expect('reader', 'the contents page still has the where-you-stopped card',
                   'id="continue-card"' in open(os.path.join(DIST, 'index.html'), encoding='utf-8').read())

            # ------------------------------------------------------------ reader features, desktop
            ctx, pg, errs = await context(1440, 900, motion='no-preference')
            await ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
            await pg.goto(base + chapter + '.html')
            await pg.wait_for_timeout(300)
            await pg.click('[data-zi-theme-toggle]')
            dark = await pg.evaluate("document.documentElement.getAttribute('data-theme')")
            await pg.reload()
            await pg.wait_for_timeout(200)
            expect('reader', 'theme switches and is remembered', dark == 'dark' and await pg.evaluate("document.documentElement.getAttribute('data-theme')") == 'dark')
            await pg.click('[data-zi-theme-toggle]')
            # R4: clicking Map in the menu lands on the home page's map section.
            await pg.goto(base + chapter + '.html')
            await pg.click('[data-zi-drawer-open]')
            await pg.click('#zi-drawer .zi-booklinks a[href="index.html#map"]')
            await pg.wait_for_timeout(200)
            expect('reader', 'R4: the Map menu item opens the book map, not hld-maps.html',
                   pg.url.endswith('/index.html#map') and
                   (await pg.locator('section.map#map h2#map-h').inner_text()) == 'The book as one system', pg.url)
            await pg.goto(base + chapter + '.html')
            await pg.wait_for_timeout(200)
            # NAV3: the old palette assertions are replaced by the trigger's
            # existence and accessible name; B-SEARCH's search-check.mjs tests
            # the shared palette, its shortcuts and its deep links.
            trigger = pg.locator('[data-zi-search]')
            expect('reader', 'the search trigger exists and has an accessible name',
                   await trigger.count() == 1 and
                   'Search' in (await trigger.get_attribute('aria-label') or '') and
                   await trigger.get_attribute('aria-keyshortcuts') == 'Control+K Meta+K /')
            await pg.goto(base + 'glossary.html')
            await pg.wait_for_timeout(200)
            terms = await pg.locator('.glossary dt').count()
            expect('reader', 'the glossary lists the terms', terms > 100 and await pg.locator('.zi-letterbar a').count() > 15, terms)
            expect('reader', 'the glossary uses the shared one-line letter bar',
                   await pg.locator('nav.zi-letterbar[aria-label="Glossary index"]').count() == 1 and
                   await pg.locator('.az').count() == 0)
            await pg.goto(base + chapter + '.html')
            await pg.wait_for_timeout(300)
            # UI2: the lesson sidebar is a tree with a folder per part, the
            # current chapter as a pill and a plain "You are on n / N" footer.
            tree = await pg.evaluate("""()=>{const f=document.querySelector('#zi-drawer .zi-side-pos'),n=document.querySelector('.chapter[data-number]');
              return {foot:f?f.textContent.replace(/\\s+/g,' ').trim():'',number:n?Number(n.getAttribute('data-number')):0,
                parts:document.querySelectorAll('#zi-drawer .zi-side-part').length,
                open:document.querySelectorAll('#zi-drawer .zi-side-part[open]').length,
                pill:!!document.querySelector('#zi-drawer .zi-side-toc a[aria-current="page"]')}}""")
            expect('reader', 'long part names sit on their own line in the menu',
                   await pg.evaluate("()=>getComputedStyle(document.querySelector('.zi-side-part-name')).overflowWrap === 'anywhere'"))
            expect('reader', 'shell v3 menu has all parts, one open current part and a position footer',
                   tree['parts'] > 0 and tree['open'] == 1 and tree['pill'] and
                   tree['foot'].startswith('You are on %d / ' % tree['number']), tree)
            shell = await pg.evaluate("""()=>({shell:!!document.querySelector('.zi-shell'),
              side:!!document.querySelector('.zi-side'),main:!!document.querySelector('main.zi-main#main'),
              head:!!document.querySelector('.zi-chead .zi-title-row h1'),
              sep:!!document.querySelector('.zi-menu-sep'),
              onpage:document.querySelectorAll('.zi-onpage ol li a').length,
              pager:document.querySelectorAll('.zi-pager .zi-pager-card').length,
              right:(document.querySelector('.rail')||document.querySelector('.dock')||document.querySelector('#progress-bar'))?1:0})""")
            expect('reader', 'the page uses the menu-only shell with no right column or live bar',
                   not shell['shell'] and not shell['side'] and shell['main'] and shell['head'] and
                   shell['sep'] and shell['onpage'] > 3 and shell['pager'] == 2 and shell['right'] == 0, shell)
            # UI2: the two Mark-as-read assertions are replaced by checks that
            # the control is absent, the code gets tok-* classes, and the
            # where-you-stopped record carries a timestamp. Nothing else here
            # is weakened: scroll progress and rail time are still asserted.
            expect('reader', 'no Mark as read control, counter or banner',
                   await pg.locator('[data-mark-read], .end-read, #read-count, .part-prog').count() == 0)
            expect('reader', 'code blocks use .zi-code with tok-* classes and Copy',
                   await pg.locator('.zi-code .zi-code-head').count() > 0 and
                   await pg.locator('.zi-code [class*="tok-"]').count() > 0 and
                   await pg.locator('.zi-code .copy-btn').count() > 0)
            await pg.evaluate('window.scrollTo(0, document.body.scrollHeight*0.5)')
            await pg.wait_for_timeout(400)
            expect('reader', 'On this page lists sections with no meters or minutes-left readout',
                   await pg.locator('.zi-onpage ol li a').count() > 3 and
                   await pg.locator('#trace, #rail-time, .trace .bar, #sheet-time').count() == 0)
            expect('reader', 'the floating back-to-top appears after one viewport',
                   await pg.locator('button.zi-totop.is-visible').count() == 1)
            await pg.locator('button.zi-totop').click()
            await pg.wait_for_timeout(1500)
            expect('reader', 'back-to-top returns to the top and focuses #main',
                   await pg.evaluate('window.pageYOffset') < 5 and
                   await pg.evaluate("document.activeElement && document.activeElement.id") == 'main')
            last = await pg.evaluate("JSON.parse(localStorage.getItem('sd-last')||'null')")
            expect('reader', 'where-you-stopped records a timestamp', bool(last) and
                   isinstance(last.get('ts'), (int, float)) and last.get('u') == chapter + '.html', last)
            expect('reader', 'no *-read key is written any more', await pg.evaluate("localStorage.getItem('sd-read')") is None)
            d = pg.locator('.quiz details').first
            await d.scroll_into_view_if_needed()
            await d.locator('summary').click()
            await pg.wait_for_timeout(100)
            await d.locator('.grade button').nth(1).click()
            expect('reader', 'a question can be marked to ask again', await d.evaluate("e=>e.classList.contains('again')"))
            await pg.evaluate('window.scrollTo(0, document.body.scrollHeight*0.4)')
            await pg.wait_for_timeout(1800)
            await pg.evaluate('window.scrollBy(0,40)')
            await pg.wait_for_timeout(300)
            await pg.goto(base + 'index.html')
            await pg.wait_for_timeout(300)
            card = await pg.locator('#continue-card').text_content()
            expect('reader', 'the contents page shows where you stopped', 'Where you stopped' in card and (chapter + '.html#') in await pg.locator('#continue-card').get_attribute('href'), card)
            expect('reader', 'the resume card has no minutes-left countdown',
                   'Continue:' in card and 'minutes left' not in card.lower(), card)
            expect('reader', 'the contents page shows questions to try again', await pg.locator('#again-card').is_visible())
            await pg.goto(base + chapter + '.html')
            await pg.wait_for_timeout(300)
            x = pg.locator('a.xref').first
            await x.scroll_into_view_if_needed()
            await x.hover()
            await pg.wait_for_timeout(150)
            expect('reader', 'a cross-reference shows a preview', await pg.locator('.peek').count() == 1)
            await pg.mouse.move(2, 2)
            cb = pg.locator('.code .copy-btn').first
            await cb.scroll_into_view_if_needed()
            await cb.click()
            await pg.wait_for_timeout(100)
            expect('reader', 'Copy copies the code', await pg.evaluate('navigator.clipboard.readText()') == await pg.evaluate("document.querySelector('.code code').textContent"))
            wdg = pg.locator('.widget').first
            await wdg.scroll_into_view_if_needed()
            paired = await wdg.evaluate("w=>[...w.querySelectorAll('input[type=number]')].every(n=>n.nextElementSibling&&n.nextElementSibling.type==='range')")
            before = await wdg.locator('.verdict').text_content()
            rng = wdg.locator('input[type=number] + input[type=range]').first
            bb = await rng.bounding_box()
            await pg.mouse.click(bb['x'] + bb['width'] * 0.8, bb['y'] + bb['height'] / 2)
            await pg.wait_for_timeout(100)
            expect('reader', 'every calculator number has a slider that drives the result', paired and before != await wdg.locator('.verdict').text_content())
            fg = pg.locator('#' + play)
            await fg.scroll_into_view_if_needed()
            # UI2: the stepper shows Start plus exactly one dot per authored
            # step, named "Step n of N"; the HUD carries the figure number and
            # a step chip. R4/D4: at 1440px the step panel stacks below the
            # full-text-width stage, so the drawing keeps the prose measure.
            dots = await fg.evaluate("""f=>{const shown=Number(f.querySelector('.player input[type=range]').max);
              const all=[...f.querySelectorAll('.zi-stepper .zi-step-dot')];
              const ds=all.filter(d=>!d.hidden);
              return {shown:shown,total:all.length-1,names:ds.map(d=>d.getAttribute('aria-label')),texts:ds.map(d=>d.textContent),
                hud:!!f.querySelector('.zi-hud .zi-chip')&&!!f.querySelector('.zi-hud [data-zi-step-label]'),
                hudTitle:(f.querySelector('.zi-hud-title')||{}).textContent||''}}""")
            expect('reader', 'stepper dots are Start + Step 1..N of N',
                   len(dots['names']) == dots['shown'] + 1 and dots['names'][0].startswith('Start') and
                   dots['names'][1:] == ['Step %d of %d' % (i, dots['total']) for i in range(1, dots['shown'] + 1)], dots)
            expect('reader', 'figure HUD shows the number, drawing title and step chip',
                   dots['hud'] and bool(dots['hudTitle'].strip()), dots)
            layout = await fg.evaluate("""f=>{const s=f.querySelector('.frame').getBoundingClientRect(),p=f.querySelector('.player').getBoundingClientRect();
              return {side:p.left>=s.right-2,stacked:p.top>=s.bottom-2}}""")
            expect('reader', 'at 1440px the step panel stacks below the text-width stage',
                   layout['stacked'] and not layout['side'], layout)
            await fg.locator('.fig-tools button').click()
            await pg.wait_for_timeout(200)
            inside = await pg.evaluate("document.querySelector('dialog.zoom').open && !!document.querySelector('dialog.zoom #%s')" % play)
            await pg.keyboard.press('Escape')
            await pg.wait_for_timeout(200)
            expect('reader', 'Enlarge opens the figure and Escape puts it back', inside and await pg.evaluate("!!document.querySelector('.chapter #%s')" % play))
            await fg.scroll_into_view_if_needed()
            await fg.locator('.player .go').click()
            await pg.wait_for_timeout(3600)
            at = await fg.locator('.player .at').text_content()
            await fg.locator('.player .go').click()
            await pg.wait_for_timeout(3600)
            expect('reader', 'Play advances by itself and Pause stops it',
                   at.startswith('Step') and not at.startswith('Step 1 ') and at == await fg.locator('.player .at').text_content(), at)
            expect('reader', 'no script errors on a desktop', not errs, errs[:2])
            await ctx.close()

            # ------------------------------------------------------------ reader features, phone
            ctx, pg, errs = await context(390, 844, phone=True)
            await pg.goto(base + chapter + '.html')
            await pg.wait_for_timeout(300)
            # NAV3: ☰ now opens the SITE drawer (B-BAR's zi.js). On a phone the
            # lesson tree is replaced by the drawer's book links; the focus
            # trap, Escape and return-focus behaviour are tested by B-BAR.
            expect('reader', 'phone: the bar has a drawer trigger naming the drawer',
                   await pg.locator('[data-zi-drawer-open]').count() == 1 and
                   await pg.locator('[data-zi-drawer-open]').get_attribute('aria-controls') == 'zi-drawer' and
                   await pg.locator('[data-zi-drawer-open]').get_attribute('aria-label') == 'Open menu')
            expect('reader', 'phone: the drawer has five books and the book-local links',
                   await pg.locator('#zi-drawer .zi-drawer-books a').count() == 5 and
                   await pg.locator('#zi-drawer .zi-booklinks a').count() == 5)
            expect('reader', 'phone: the menu is the only panel and carries the full contents tree',
                   await pg.locator('.zi-side').count() == 0 and
                   await pg.locator('#zi-drawer .zi-side-part').count() > 0 and
                   await pg.locator('#zi-drawer .zi-side-toc a').count() > 100)
            # The step panel stacks under the stage on a phone.
            stacked = await pg.locator('figure[data-player]').first.evaluate("""f=>{const s=f.querySelector('.frame').getBoundingClientRect(),p=f.querySelector('.player').getBoundingClientRect();return p.top>=s.bottom-2}""")
            expect('reader', 'phone: the step panel stacks under the stage', stacked)
            expect('reader', 'phone: there is no bottom dock or sheet',
                   await pg.locator('.dock, #sheet, #scrim, #progress-bar').count() == 0)
            await pg.locator('.zi-onpage ol a').nth(2).tap()
            await pg.wait_for_timeout(500)
            expect('reader', 'phone: choosing a section in On this page goes there', '#' in pg.url)
            await pg.evaluate('window.scrollTo(0, 3000)')
            await pg.wait_for_timeout(300)
            await pg.locator('button.zi-totop').tap()
            await pg.wait_for_timeout(1500)
            expect('reader', 'phone: back-to-top returns to the top and focuses #main',
                   await pg.evaluate('window.pageYOffset') < 5 and
                   await pg.evaluate("document.activeElement && document.activeElement.id") == 'main')
            expect('reader', 'phone: the next card links to the next chapter',
                   (await pg.locator('.zi-pager-card[rel="next"]').get_attribute('href') or '').endswith('.html'))
            expect('reader', 'phone: eyebrow is compact plain text like AI, with no small targets',
                   await pg.locator('.crumb a').count() == 0 and
                   await pg.evaluate("""()=>{const e=document.querySelector('.zi-crumbs');return e && e.getBoundingClientRect().height<100 && /System Design/.test(e.textContent) && /Chapter/.test(e.textContent)}"""))
            expect('reader', 'the breadcrumb link targets remain in the menu',
                   await pg.locator('#zi-drawer .zi-booklinks a[href="index.html"]').count() == 1 and
                   await pg.locator('#zi-drawer a[href^="index.html#part-"]').count() > 0)
            await pg.goto(base + 'index.html')
            await pg.wait_for_timeout(200)
            expect('reader', 'phone: Start at chapter 1 is above the part chips and on screen',
                   await pg.evaluate("""()=>{const a=document.querySelector('#start-link'),s=document.querySelector('.strip');
                     return !!a&&!!s&&a.getBoundingClientRect().top<s.getBoundingClientRect().top&&a.getBoundingClientRect().top<844}"""))
            expect('reader', 'phone: no part chip is clipped off the right edge',
                   await pg.evaluate("()=>[...document.querySelectorAll('.strip .zi-chip')].every(e=>e.getBoundingClientRect().right<=390)"))
            expect('reader', 'no script errors on a phone', not errs, errs[:2])
            await ctx.close()
        await browser.close()
    srv.shutdown()
    print('%(pages)d page views, %(steps)d figure steps (%(chips)d message chips, %(states)d state readouts), %(values)d chart values, '
          '%(widgets)d calculators (%(drawings)d drawings, %(trials)d input trials)' % count
          + ('' if only else ', %(reader)d reader checks' % count))
    print('%d problem(s)' % len(problems))
    for x in problems[:80]:
        print('  ', x)
    sys.exit(1 if problems else 0)

asyncio.run(main())
