#!/usr/bin/env node
/*
 * NAV5 shell-v3 fixture check + screenshots.
 *
 * Serves the worktree under /0i/ on a SHELL-owned port (8600 by
 * default, ZI_PORT overrides it within 8600-8609), then loads both fixtures
 * with Playwright. It checks the shell-v3 contract: no left panel or grid,
 * a centred main column, the menu separator and heading row, collapsed
 * contents with only the current part open, one current "This book" item per
 * group, the theme icon of the target theme, the one codespaces book link,
 * menu focus behaviour, the floating back-to-top, no sideways scroll, and no
 * console or page errors. Screenshots at 1440 and 390, light and dark, with
 * the menu closed and open, land in NAV5/SHELL/shots.
 *
 * Run:
 *   NODE_PATH=<node_modules> ZI_PORT=8600 node scripts/check-shell.cjs
 *
 * NAV6 adds two checks over a built public/ site: a cross-book theme matrix
 * (toggle on each page, then load every other one, including a stale
 * aieb:v1 theme and ?theme= on AI) and the I4 "book homes look the same" DOM
 * order check. They report FAIL clearly until phase B lands. --fixtures-only
 * skips them so the fixture suite can pass on its own.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..');
// Screenshots and the log go outside the repository (override with ZI_SHELL_OUT).
const OUT = process.env.ZI_SHELL_OUT || path.join(os.tmpdir(), 'zi-check-shell');
const LOG = path.join(OUT, 'check-shell.log');
const PORT = Number(process.env.ZI_PORT || 8600);
if (!Number.isInteger(PORT) || PORT < 8600 || PORT > 8609) {
  throw new Error(`ZI_PORT must be inside SHELL's range 8600-8609 (got ${PORT})`);
}
const PREFIX = '/0i/';
const PUBLIC_PREFIX = '/zero-index-public/';
const FIXTURES = ['shell.html', 'shell-home.html'];
const WIDTHS = [360, 390, 768, 1280, 1440, 1600];
const SHOT_WIDTHS = [390, 1440];
const THEMES = ['light', 'dark'];
const CODESPACES = 'https://codespaces.new/kayumuzzaman/0i?devcontainer_path=.devcontainer/ai-engineering/devcontainer.json';
const FIXTURES_ONLY = process.argv.includes('--fixtures-only');
const PUBLIC_ROOT = path.join(ROOT, 'public');

// Pages the cross-book theme matrix walks. Reliable built-site paths, one
// chapter per Node book and one AI chapter; the site home and 404 too.
const THEME_PAGES = [
  ['site home', 'index.html'],
  ['site 404', '404.html'],
  ['AI home', 'ai-engineering/index.html'],
  ['AI chapter', 'ai-engineering/chapters/12-embeddings.html'],
  ['System Design home', 'system-design/index.html'],
  ['System Design chapter', 'system-design/caching.html'],
  ['SQL and NoSQL home', 'sql-and-nosql/index.html'],
  ['SQL and NoSQL chapter', 'sql-and-nosql/changing-data.html'],
  ['Behind the Login home', 'authentication-and-security/index.html'],
  ['Behind the Login chapter', 'authentication-and-security/access-id-refresh-tokens.html'],
  ['URL to Pixels', 'url-to-pixels/index.html']
];

// I4: the shared block sequence of packages/book-kit/build.mjs indexPage().
// The first matching selector wins, so generators may keep legacy aliases.
const HOME_BLOCKS = [
  ['crumb', ['.zi-crumbs']],
  ['edition line', ['.tag-row']],
  ['h1', ['.zi-title-row h1', 'h1']],
  ['subtitle', ['p.sub.zi-lede', 'p.zi-lede']],
  ['author line', ['.byline']],
  ['description', ['p.intro']],
  ['stats line', ['.statline']],
  ['part chips', ['.strip .zi-chip', '.strip a.dchip']],
  ['two buttons', ['.actions .btn']],
  ['published line', ['.status', '#home-status']],
  ['map section', ['section.map', 'section[aria-labelledby="map-h"]']],
  ['browse by topic', ['section[aria-label="Browse by topic"]']],
  ['part cards', ['.toc.topic-grid section.part', '.toc .part.zi-panel', 'section.part.zi-panel']]
];
const HOME_PAGES = [
  ['System Design', 'system-design/index.html'],
  ['SQL and NoSQL', 'sql-and-nosql/index.html'],
  ['Behind the Login', 'authentication-and-security/index.html'],
  ['AI Engineering', 'ai-engineering/index.html']
];

function loadPlaywright() {
  const candidates = [
    '@playwright/test',
    path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules', '@playwright', 'test')
  ];
  for (const candidate of candidates) {
    try { return require(candidate); } catch (e) { /* try the next location */ }
  }
  throw new Error('Playwright (@playwright/test) not found; set NODE_PATH to a local install');
}

function urlFor(file, theme, hash) {
  return `http://127.0.0.1:${PORT}${PREFIX}scripts/fixtures/${file}?theme=${theme}${hash || ''}`;
}

function urlForPublic(file, theme) {
  return `http://127.0.0.1:${PORT}${PUBLIC_PREFIX}${file}?theme=${theme}`;
}

// No ?theme= here: the theme test must exercise the stored setting, not the
// AI preview override.
function publicUrl(file, query) {
  return `http://127.0.0.1:${PORT}${PUBLIC_PREFIX}${file}${query || ''}`;
}

function waitForServer() {
  return new Promise((resolve, reject) => {
    let tries = 0;
    const attempt = () => {
      http.get(urlFor('shell.html', 'light'), (res) => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else retry();
      }).on('error', retry);
    };
    const retry = () => {
      tries += 1;
      if (tries > 100) reject(new Error('local server did not start'));
      else setTimeout(attempt, 100);
    };
    attempt();
  });
}

async function currentLabels(page) {
  return page.evaluate(() => Array.prototype.map.call(
    document.querySelectorAll('.zi-booklinks'),
    (group) => {
      const current = group.querySelector('a[aria-current="page"]');
      return {
        count: group.querySelectorAll('a[aria-current="page"]').length,
        label: current ? current.textContent.replace(/\s+/g, ' ').trim() : ''
      };
    }
  ));
}

async function checkHighlights(page, results, expected, note) {
  // expected === null means a chapter page: zero current book links.
  const wanted = expected === null ? 0 : 1;
  const groups = await currentLabels(page);
  if (!groups.length) results.push(`FAIL highlight: no .zi-booklinks (${note})`);
  groups.forEach((group) => {
    if (group.count !== wanted) {
      results.push(`FAIL highlight: ${group.count} current links, expected ${wanted} (${note})`);
    } else if (expected && group.label !== expected) {
      results.push(`FAIL highlight: expected ${expected}, got ${group.label} (${note})`);
    } else results.push(`PASS highlight ${wanted ? group.label : 'none on chapter page'} (${note})`);
  });
}

// R5: neither the two-column wrapper nor the always-visible panel may exist.
// The single main column is centred in the full viewport at desktop widths.
async function checkShellFrame(page, results, width, note) {
  const m = await page.evaluate(() => {
    const main = document.querySelector('main.zi-main');
    const rect = main ? main.getBoundingClientRect() : null;
    const prose = main ? main.querySelector('.zi-chead, section') : null;
    const proseRect = prose ? prose.getBoundingClientRect() : null;
    return {
      side: document.querySelectorAll('.zi-side').length,
      shell: document.querySelectorAll('.zi-shell').length,
      left: rect ? rect.left : -1,
      right: rect ? window.innerWidth - rect.right : -1,
      proseLeft: proseRect ? proseRect.left : -1,
      proseRight: proseRect ? window.innerWidth - proseRect.right : -1
    };
  });
  results.push(m.side === 0 && m.shell === 0
    ? `PASS no left panel: ${m.side} .zi-side, ${m.shell} .zi-shell (${note})`
    : `FAIL left panel present: ${m.side} .zi-side, ${m.shell} .zi-shell (${note})`);
  if (width === 1280 || width === 1440) {
    results.push(Math.abs(m.left - m.right) <= 1
      ? `PASS main centred: gaps ${m.left}/${m.right} (${note})`
      : `FAIL main not centred: gaps ${m.left}/${m.right} (${note})`);
    results.push(Math.abs(m.proseLeft - m.proseRight) <= 1
      ? `PASS text column centred: gaps ${m.proseLeft}/${m.proseRight} (${note})`
      : `FAIL text column not centred: gaps ${m.proseLeft}/${m.proseRight} (${note})`);
  }
}

// R6: styled separator between the five books and the book heading row.
async function checkSeparator(page, results, note) {
  const m = await page.evaluate(() => {
    const sep = document.querySelector('#zi-drawer hr.zi-menu-sep');
    if (!sep) return null;
    const prev = sep.previousElementSibling;
    const next = sep.nextElementSibling;
    const box = sep.getBoundingClientRect();
    const cs = getComputedStyle(sep);
    const tab = getComputedStyle(sep, '::before');
    const root = getComputedStyle(document.documentElement);
    const rgb = (value) => {
      let hex = String(value || '').trim().replace('#', '');
      if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
      if (hex.length !== 6) return null;
      return `rgb(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)})`;
    };
    return {
      above: prev ? Math.round((box.top - prev.getBoundingClientRect().bottom) * 10) / 10 : -1,
      below: next ? Math.round((next.getBoundingClientRect().top - box.bottom) * 10) / 10 : -1,
      rule: parseFloat(cs.borderTopWidth),
      tabWidth: parseFloat(tab.width),
      tabHeight: parseFloat(tab.height),
      tabContent: tab.content,
      hidden: sep.getAttribute('aria-hidden'),
      accent: rgb(root.getPropertyValue('--book-ink')),
      ruleColour: cs.borderTopColor,
      headMark: !!document.querySelector('#zi-drawer .zi-side-head .zi-side-mark'),
      headName: (document.querySelector('#zi-drawer .zi-side-name') || {}).textContent || '',
      headCount: (document.querySelector('#zi-drawer .zi-side-count') || {}).textContent || ''
    };
  });
  if (!m) { results.push(`FAIL menu separator missing (${note})`); return; }
  results.push(m.above >= 16 ? `PASS separator space above ${m.above}px (${note})`
    : `FAIL separator space above ${m.above}px (${note})`);
  results.push(m.below >= 16 ? `PASS separator space below ${m.below}px (${note})`
    : `FAIL separator space below ${m.below}px (${note})`);
  results.push(m.rule === 1 ? `PASS separator 1px rule (${note})`
    : `FAIL separator rule ${m.rule}px (${note})`);
  results.push(m.tabWidth === 24 && m.tabHeight === 3 && m.tabContent !== 'none'
    ? `PASS separator 24x3 tab (${note})`
    : `FAIL separator tab ${m.tabWidth}x${m.tabHeight} content=${m.tabContent} (${note})`);
  results.push(m.hidden === 'true' ? `PASS separator aria-hidden (${note})`
    : `FAIL separator aria-hidden=${m.hidden} (${note})`);
  results.push(m.ruleColour === m.accent ? `PASS separator uses book accent ${m.ruleColour} (${note})`
    : `FAIL separator colour ${m.ruleColour}, expected ${m.accent} (${note})`);
  results.push(m.headMark && m.headName.trim().length > 0 && /\d+ (chapters|stages)/.test(m.headCount)
    ? `PASS heading row: 0i mark, short name, chapter count (${note})`
    : `FAIL heading row ${JSON.stringify(m)} (${note})`);
}

// R1/D2: the generator's markup is the only source of part state.
async function checkParts(page, results, expectedOpen, note) {
  const parts = await page.evaluate(() => Array.prototype.map.call(
    document.querySelectorAll('#zi-drawer details.zi-side-part'),
    (part) => ({
      open: part.open,
      current: !!part.querySelector('a[aria-current="page"]'),
      key: part.getAttribute('data-part')
    })
  ));
  const open = parts.filter((part) => part.open);
  const ok = open.length === expectedOpen &&
    (expectedOpen === 0 || (open.length === 1 && open[0].current));
  results.push(ok
    ? `PASS ${parts.length} parts, ${expectedOpen} open (${note})`
    : `FAIL parts: ${open.length} open, expected ${expectedOpen}; ${JSON.stringify(parts)} (${note})`);
  const overview = await page.evaluate(() => {
    const el = document.querySelector('#zi-drawer .zi-side-toc a.zi-side-overview');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      text: el.textContent.replace(/\s+/g, ' ').trim(),
      size: cs.fontSize,
      arrow: getComputedStyle(el, '::after').content
    };
  });
  results.push(overview && overview.text === 'Part overview' &&
    overview.size === '12px' && (overview.arrow.indexOf('2192') >= 0 || overview.arrow.indexOf('→') >= 0)
    ? `PASS Part overview is a small muted link with an arrow (${note})`
    : `FAIL Part overview style ${JSON.stringify(overview)} (${note})`);
}

// D3: Codespaces moved from the bar into the menu, unchanged.
async function checkCodespaces(page, results, note) {
  const m = await page.evaluate(() => {
    const link = document.querySelector('#zi-drawer .zi-booklinks a[aria-label="Open in Codespaces"]');
    if (!link) return null;
    return {
      href: link.getAttribute('href'),
      label: link.getAttribute('aria-label'),
      title: link.getAttribute('title'),
      icon: (link.querySelector('[data-ico]') || {}).getAttribute &&
        link.querySelector('[data-ico]').getAttribute('data-ico'),
      text: link.textContent.replace(/\s+/g, ' ').trim(),
      display: getComputedStyle(link).display,
      last: link === link.closest('ul').lastElementChild.querySelector('a'),
      inBar: !!document.querySelector('.zi-bar [aria-label="Open in Codespaces"]')
    };
  });
  results.push(m && m.href === CODESPACES && m.label === 'Open in Codespaces' &&
    m.title === 'Open in Codespaces' && m.icon === 'codespaces' &&
    m.text === 'Open in Codespaces' && !m.inBar && m.display !== 'none'
    ? `PASS Codespaces is the last visible menu item with unchanged href/label/icon (${note})`
    : `FAIL Codespaces ${JSON.stringify(m)} (${note})`);
}

// O7/R3: one quiet control, showing the icon of the theme it switches to.
async function checkThemeButton(page, results, theme, note) {
  const m = await page.evaluate(() => {
    const button = document.querySelector('.zi-bar [data-zi-theme-toggle]');
    if (!button) return null;
    const box = button.getBoundingClientRect();
    const cs = getComputedStyle(button);
    const icons = Array.prototype.filter.call(
      button.querySelectorAll('[data-zi-theme-icon]'),
      (el) => getComputedStyle(el).display !== 'none'
    ).map((el) => el.getAttribute('data-zi-theme-icon'));
    return {
      width: box.width, height: box.height,
      background: cs.backgroundColor, border: cs.borderTopColor,
      icons: icons, label: button.getAttribute('aria-label'),
      count: document.querySelectorAll('.zi-bar [data-zi-theme-toggle]').length
    };
  });
  const wanted = theme === 'dark' ? 'sun' : 'moon';
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  const transparent = (value) => /rgba\([^)]*,\s*0\)/.test(value || '') || value === 'transparent';
  results.push(m && m.count === 1 && m.width === 44 && m.height === 44 &&
    transparent(m.background) && transparent(m.border)
    ? `PASS one quiet 44px theme button (${note})`
    : `FAIL theme button ${JSON.stringify(m)} (${note})`);
  results.push(m && m.icons.length === 1 && m.icons[0] === wanted && m.label === label
    ? `PASS theme icon ${wanted} for ${theme} theme (${note})`
    : `FAIL theme icon ${JSON.stringify(m && m.icons)}, label ${m && m.label} (${note})`);
}

async function checkDrawerStructure(page, results, note, expectPos) {
  const data = await page.evaluate(() => {
    const drawer = document.querySelector('#zi-drawer');
    return {
      structured: drawer.classList.contains('zi-side-structured'),
      scroll: !!drawer.querySelector('.zi-side-scroll'),
      head: !!drawer.querySelector('.zi-side-head'),
      pos: !!drawer.querySelector('.zi-side-pos')
    };
  });
  results.push(data.structured && data.scroll && data.head && data.pos === expectPos
    ? `PASS menu has fixed head, one scroll row${expectPos ? ' and position strip' : ' (no strip on non-chapter page)'} (${note})`
    : `FAIL menu structure ${JSON.stringify(data)} expected pos=${expectPos} (${note})`);
}

// R1: focus trap, Escape and focus return still work; the current chapter is
// revealed in the scroll row when the menu opens; toggling is not remembered.
async function checkMenuBehaviour(page, results, note, isChapter) {
  const opener = page.locator('[data-zi-drawer-open]').first();
  await opener.click();
  await page.locator('#zi-drawer').waitFor({ state: 'visible' });
  await page.waitForTimeout(150);
  const opened = await page.evaluate(() => ({
    expanded: document.querySelector('[data-zi-drawer-open]').getAttribute('aria-expanded'),
    inside: !!document.activeElement.closest('#zi-drawer')
  }));
  results.push(opened.expanded === 'true' && opened.inside
    ? `PASS menu opens with focus inside (${note})`
    : `FAIL menu open state ${JSON.stringify(opened)} (${note})`);

  if (isChapter) {
    const revealed = await page.evaluate(() => {
      const sc = document.querySelector('#zi-drawer .zi-side-scroll');
      const link = document.querySelector('#zi-drawer .zi-side-toc a[aria-current="page"]');
      if (!sc || !link) return null;
      const b = sc.getBoundingClientRect();
      const l = link.getBoundingClientRect();
      return l.top >= b.top - 1 && l.bottom <= b.bottom + 1;
    });
    results.push(revealed === true ? `PASS current chapter visible in menu scroll row (${note})`
      : `FAIL current chapter not revealed: ${revealed} (${note})`);
    for (let i = 0; i < 12; i += 1) await page.keyboard.press('Tab');
    const trapped = await page.evaluate(() => !!document.activeElement.closest('#zi-drawer'));
    results.push(trapped ? `PASS menu traps focus (${note})`
      : `FAIL menu focus escaped (${note})`);
  }

  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  const closed = await page.evaluate(() => {
    const open = document.querySelector('[data-zi-drawer-open]');
    return {
      hidden: document.querySelector('#zi-drawer').hidden,
      expanded: open.getAttribute('aria-expanded'),
      focus: document.activeElement === open
    };
  });
  results.push(closed.hidden && closed.expanded === 'false' && closed.focus
    ? `PASS Escape closes menu and returns focus to ☰ (${note})`
    : `FAIL menu close ${JSON.stringify(closed)} (${note})`);

  await opener.click();
  await page.locator('#zi-drawer').waitFor({ state: 'visible' });
  const before = await page.evaluate(() => Array.prototype.map.call(
    document.querySelectorAll('#zi-drawer details.zi-side-part'), (p) => p.open));
  await page.locator('#zi-drawer details.zi-side-part[data-part="0"] > summary').click();
  const toggled = await page.evaluate(() => document.querySelector(
    '#zi-drawer details.zi-side-part[data-part="0"]').open);
  results.push(toggled === !before[0] ? `PASS part expands by mouse (${note})`
    : `FAIL part toggle ${before[0]} -> ${toggled} (${note})`);
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const after = await page.evaluate(() => Array.prototype.map.call(
    document.querySelectorAll('#zi-drawer details.zi-side-part'), (p) => p.open));
  results.push(JSON.stringify(after) === JSON.stringify(before)
    ? `PASS part state is not remembered on reload (${note})`
    : `FAIL part state persisted: ${JSON.stringify(before)} -> ${JSON.stringify(after)} (${note})`);
}

// REVIEW-4.1 / R5: at the bottom no text sits under the fixed back-to-top.
async function checkFooterClearance(page, results, width, theme, file, note) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(150);
  const hits = await page.evaluate(() => {
    const button = document.querySelector('button.zi-totop');
    const box = button.getBoundingClientRect();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = [];
    let node;
    while ((node = walker.nextNode())) {
      const text = (node.nodeValue || '').trim();
      if (!text || button.contains(node)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      for (let i = 0; i < rects.length; i += 1) {
        const r = rects[i];
        if (Math.min(r.bottom, box.bottom) > Math.max(r.top, box.top) + 0.5 &&
            Math.min(r.right, box.right) > Math.max(r.left, box.left) + 0.5) {
          found.push(text.slice(0, 30));
          break;
        }
      }
    }
    return found;
  });
  results.push(hits.length === 0
    ? `PASS back-to-top covers no text at bottom (${note})`
    : `FAIL back-to-top covers text at bottom: ${hits.join(' | ')} (${note})`);
}

// REVIEW-2.1 / REVIEW-1.2: one left edge and a tight On this page row pitch.
async function checkLayout(page, results, width, note) {
  const m = await page.evaluate(() => {
    const selectors = ['h1', '.zi-onpage', '#mental-model h2', '#mental-model p', '#overview-detail h2', '.zi-sources ol'];
    const lefts = selectors.map((selector) => {
      const el = document.querySelector(selector);
      return el ? Math.round(el.getBoundingClientRect().left * 10) / 10 : null;
    }).filter((value) => value !== null);
    const onpage = document.querySelector('.zi-onpage');
    if (!onpage) return { lefts: lefts, cols: 0, pitch: null, padding: null };
    const list = onpage.querySelector('ol');
    const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length;
    const tops = Array.prototype.map.call(list.querySelectorAll('li'),
      (li) => Math.round(li.getBoundingClientRect().top * 10) / 10);
    return {
      lefts: lefts,
      cols: cols,
      pitch: tops.length > cols ? Math.round((tops[cols] - tops[0]) * 10) / 10 : null,
      padding: parseFloat(getComputedStyle(onpage).paddingTop)
    };
  });
  const spread = m.lefts.length > 1 ? Math.max.apply(null, m.lefts) - Math.min.apply(null, m.lefts) : 0;
  results.push(spread <= 1 ? `PASS one left edge: spread ${spread}px ${m.lefts.join('/')} (${note})`
    : `FAIL two left edges: spread ${spread}px ${m.lefts.join('/')} (${note})`);
  if (m.pitch === null) {
    results.push(`PASS On this page pitch: no box on this page type (${note})`);
    return;
  }
  const phone = width <= 600;
  const okPitch = phone ? m.pitch >= 34 && m.pitch <= 38 : m.pitch >= 28 && m.pitch <= 32;
  results.push(okPitch ? `PASS On this page pitch ${m.pitch}px, ${m.cols} cols (${note})`
    : `FAIL On this page pitch ${m.pitch}px, ${m.cols} cols (${note})`);
  results.push(m.padding <= 14 ? `PASS On this page padding ${m.padding}px (${note})`
    : `FAIL On this page padding ${m.padding}px (${note})`);
}

async function checkBackToTop(page, results, note) {
  const atTop = await page.evaluate(() => {
    const button = document.querySelector('button.zi-totop');
    return !!button && !button.classList.contains('is-visible') &&
      getComputedStyle(button).visibility === 'hidden' &&
      button.getAttribute('aria-label') === 'Back to top';
  });
  results.push(atTop ? `PASS back-to-top hidden at top (${note})`
    : `FAIL back-to-top hidden at top (${note})`);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(150);
  const shown = await page.evaluate(() => {
    const button = document.querySelector('button.zi-totop');
    return !!button && button.classList.contains('is-visible') &&
      getComputedStyle(button).visibility === 'visible';
  });
  results.push(shown ? `PASS back-to-top shown after one viewport (${note})`
    : `FAIL back-to-top shown after one viewport (${note})`);

  await page.locator('button.zi-totop').click({ timeout: 5000 });
  await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(120);
  const after = await page.evaluate(() => ({
    y: window.scrollY,
    focus: document.activeElement && document.activeElement.id,
    hidden: !document.querySelector('button.zi-totop').classList.contains('is-visible')
  }));
  results.push(after.y < 2 ? `PASS back-to-top click scrollY=${after.y} (${note})`
    : `FAIL back-to-top click scrollY=${after.y} (${note})`);
  results.push(after.focus === 'main' ? `PASS focus on #main (${note})`
    : `FAIL focus on #main, got ${after.focus} (${note})`);
  results.push(after.hidden ? `PASS back-to-top hidden again (${note})`
    : `FAIL back-to-top hidden again (${note})`);
}

async function menuShot(page, note, name) {
  await page.locator('[data-zi-drawer-open]').first().click();
  await page.locator('#zi-drawer').waitFor({ state: 'visible' });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(OUT, name) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(60);
}

// Geometry inside the menu can only be measured while it is open.
async function withMenu(page, fn) {
  await page.locator('[data-zi-drawer-open]').first().click();
  await page.locator('#zi-drawer').waitFor({ state: 'visible' });
  await page.waitForTimeout(150);
  try { return await fn(); }
  finally {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
  }
}

async function checkBuiltPage(page, results, note) {
  const legacy = await page.evaluate(() => ({
    side: document.querySelectorAll('.zi-side').length,
    shell: document.querySelectorAll('.zi-shell').length
  }));
  if (legacy.side || legacy.shell) {
    results.push(`SKIP built page still emits the NAV4 panel (${note}); generators adopt shell v3 in phase B`);
    return;
  }
  await checkShellFrame(page, results, 1280, note);
  const hasToc = await page.evaluate(() => !!document.querySelector('#zi-drawer .zi-side-toc'));
  if (!hasToc) {
    // URL to Pixels has stages, not parts, so it has no separator tree.
    results.push(`PASS no contents tree or separator expected in this book (${note})`);
    return;
  }
  await withMenu(page, () => checkSeparator(page, results, note));
  await checkParts(page, results, 0, note);
}

/* NAV6 R1: one theme for the whole site. Toggle on every page, then load all
   the others in the same browser context and require the same data-theme. The
   stale aieb:v1 case and ?theme= on AI are covered as well. */
async function checkCrossBookTheme(browser, results) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce'
  });
  try {
    const page = await context.newPage();
    const missing = THEME_PAGES.filter(([, file]) => !fs.existsSync(path.join(PUBLIC_ROOT, file)));
    if (missing.length) {
      results.push(`FAIL cross-book theme: missing built pages ${missing.map(([label, file]) => `${label} (${file})`).join(', ')}`);
      return;
    }
    const state = () => page.evaluate(() => ({
      theme: document.documentElement.getAttribute('data-theme'),
      stored: localStorage.getItem('book-theme'),
      legacy: localStorage.getItem('aieb:v1')
    }));
    const settle = () => page.waitForTimeout(80);

    for (const [label, file] of THEME_PAGES) {
      await page.goto(publicUrl(file), { waitUntil: 'load' });
      await settle();
      const toggle = page.locator('[data-zi-theme-toggle]').first();
      if (!(await toggle.count())) {
        results.push(`FAIL cross-book theme: no theme toggle on ${label} (${file})`);
        continue;
      }
      const before = await state();
      const expected = before.theme === 'dark' ? 'light' : 'dark';
      await toggle.click();
      await settle();
      const after = await state();
      results.push(after.theme === expected && after.stored === expected
        ? `PASS cross-book theme: toggled ${label} to ${expected} (book-theme ${after.stored})`
        : `FAIL cross-book theme: toggled ${label} -> data-theme ${after.theme}, book-theme ${after.stored}; expected ${expected}`);
      results.push(after.legacy === before.legacy
        ? `PASS cross-book theme: toggle on ${label} left aieb:v1 untouched`
        : `FAIL cross-book theme: toggle on ${label} also wrote aieb:v1 (only book-theme may be written)`);

      for (const [otherLabel, otherFile] of THEME_PAGES) {
        if (otherFile === file) continue;
        await page.goto(publicUrl(otherFile), { waitUntil: 'load' });
        await settle();
        const got = await state();
        results.push(got.theme === expected && got.stored === expected
          ? `PASS cross-book theme: ${label}=${expected} -> ${otherLabel}=${got.theme}`
          : `FAIL cross-book theme: ${label}=${expected} but ${otherLabel}=${got.theme} (book-theme ${got.stored})`);
      }
    }

    // A stale legacy AI value must never win over the one stored setting.
    await page.goto(publicUrl('index.html'), { waitUntil: 'load' });
    await page.evaluate(() => {
      localStorage.setItem('aieb:v1', JSON.stringify({ theme: 'dark' }));
      localStorage.setItem('book-theme', 'light');
    });
    for (const [label, file] of THEME_PAGES) {
      await page.goto(publicUrl(file), { waitUntil: 'load' });
      await settle();
      const got = await state();
      results.push(got.theme === 'light'
        ? `PASS cross-book theme: stale aieb:v1=dark, book-theme=light -> ${label}=light`
        : `FAIL cross-book theme: stale aieb:v1=dark, book-theme=light but ${label}=${got.theme} (expected light)`);
    }

    // ?theme= still previews on AI without being persisted.
    for (const [label, file] of THEME_PAGES.filter(([name]) => name.startsWith('AI'))) {
      await page.goto(publicUrl(file, '?theme=dark'), { waitUntil: 'load' });
      await settle();
      const got = await state();
      results.push(got.theme === 'dark' && got.stored === 'light'
        ? `PASS cross-book theme: ?theme=dark wins on ${label} without writing book-theme`
        : `FAIL cross-book theme: ?theme=dark on ${label} -> data-theme ${got.theme}, book-theme ${got.stored} (expected dark, light)`);
    }
  } finally {
    await context.close();
  }
}

/* NAV6 I4: the four book homes share one sequence of shared blocks, with AI
   extras only after the part cards. Uses the class names of the Node homes'
   packages/book-kit/build.mjs indexPage() template. */
async function checkBookHomes(browser, results) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce'
  });
  try {
    const page = await context.newPage();
    const missing = HOME_PAGES.filter(([, file]) => !fs.existsSync(path.join(PUBLIC_ROOT, file)));
    if (missing.length) {
      results.push(`FAIL homes look the same: missing built pages ${missing.map(([label, file]) => `${label} (${file})`).join(', ')}`);
      return;
    }
    const sequences = [];
    for (const [label, file] of HOME_PAGES) {
      await page.goto(publicUrl(file), { waitUntil: 'load' });
      const data = await page.evaluate((blocks) => {
        const main = document.querySelector('main.zi-main') || document.querySelector('main');
        if (!main) return { error: 'no <main>' };
        const all = Array.prototype.slice.call(main.querySelectorAll('*'));
        const orderOf = (el) => all.indexOf(el);
        const found = blocks.map(([name, selectors]) => {
          let el = null;
          for (const selector of selectors) {
            el = main.querySelector(selector);
            if (el) break;
          }
          return { name, ordinal: el ? orderOf(el) : -1 };
        });
        const cards = Array.prototype.filter.call(
          main.querySelectorAll('.toc.topic-grid section.part, .toc .part.zi-panel, section.part.zi-panel'),
          (el) => all.indexOf(el) >= 0
        );
        const cardEnd = cards.length ? Math.max.apply(null, cards.map(orderOf)) : -1;
        // Only block-level AI-only sections count: a chapter link named
        // "Capstone, ..." inside a part card is not an extra block.
        const extras = all.filter((el) => {
          if (!/^(SECTION|DIV|ARTICLE)$/.test(el.tagName) || cards.indexOf(el) >= 0) return false;
          const cls = typeof el.className === 'string' ? el.className : '';
          const heading = el.querySelector('h1, h2, h3');
          const text = heading ? (heading.textContent || '').replace(/\s+/g, ' ').trim() : '';
          return /workspace|capstone/i.test(cls + ' ' + (el.id || '')) ||
            /^(Your workspace|Capstone)\b/i.test(text);
        }).map((el) => ({ name: (el.id || el.className || el.tagName).toString().slice(0, 32), ordinal: orderOf(el) }));
        return { found: found, cardEnd: cardEnd, extras: extras };
      }, HOME_BLOCKS);

      if (data.error) {
        results.push(`FAIL homes look the same: ${label} (${file}) has ${data.error}`);
        continue;
      }
      const absent = data.found.filter((block) => block.ordinal < 0).map((block) => block.name);
      const outOfOrder = [];
      for (let i = 1; i < data.found.length; i += 1) {
        const prev = data.found[i - 1], next = data.found[i];
        if (prev.ordinal >= 0 && next.ordinal >= 0 && next.ordinal <= prev.ordinal) {
          outOfOrder.push(`${prev.name} > ${next.name}`);
        }
      }
      const early = data.extras.filter((extra) => data.cardEnd < 0 || extra.ordinal <= data.cardEnd);
      const ok = !absent.length && !outOfOrder.length && !early.length && data.cardEnd >= 0;
      results.push(ok
        ? `PASS homes look the same: ${label} has ${data.found.map((block) => block.name).join(' > ')}, AI extras after part cards`
        : `FAIL homes look the same: ${label} (${file}): missing [${absent.join(', ')}], out of order [${outOfOrder.join(', ')}], extras before part cards [${early.map((extra) => extra.name).join(', ')}]`);
      if (!absent.length && !outOfOrder.length) sequences.push(data.found.map((block) => block.name).join(' > '));
    }
    if (sequences.length === HOME_PAGES.length && sequences.every((seq) => seq === sequences[0])) {
      results.push(`PASS homes look the same: all four book homes follow ${sequences[0]}`);
    } else {
      results.push(`FAIL homes look the same: not all four homes share one block sequence (${sequences.length}/${HOME_PAGES.length} complete)`);
    }
  } finally {
    await context.close();
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zi-shell-v3-'));
  fs.symlinkSync(ROOT, path.join(tmp, '0i'), 'dir');
  // Built pages expect /0i/...; this alias keeps fixtures and real
  // pages on the same local server.
  if (fs.existsSync(path.join(ROOT, 'public'))) {
    fs.symlinkSync(path.join(ROOT, 'public'), path.join(tmp, 'zero-index-public'), 'dir');
  }
  const server = spawn('python3', [
    '-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', tmp
  ], { stdio: 'ignore' });
  const results = [];
  let browser;

  try {
    const { chromium } = loadPlaywright();
    await waitForServer();
    browser = await chromium.launch({ headless: true });

    for (const file of FIXTURES) {
      for (const theme of THEMES) {
        for (const width of WIDTHS) {
          const context = await browser.newContext({
            viewport: { width, height: width === 390 || width === 360 ? 844 : 900 },
            colorScheme: theme,
            reducedMotion: 'reduce',
            deviceScaleFactor: 1
          });
          try {
            const page = await context.newPage();
            const errors = [];
            page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
            page.on('pageerror', (err) => errors.push(err.message));
            await page.goto(urlFor(file, theme), { waitUntil: 'load', timeout: 60000 });
            await page.evaluate(() => document.fonts.ready);
            const note = `${file} ${width} ${theme}`;
            const slug = file.replace('.html', '');
            const overflow = await page.evaluate(() =>
              Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
            results.push(overflow <= 1 ? `PASS no sideways scroll: ${overflow}px (${note})`
              : `FAIL sideways scroll: ${overflow}px (${note})`);

            await checkLayout(page, results, width, note);
            await checkShellFrame(page, results, width, note);
            await checkThemeButton(page, results, theme, note);
            if (SHOT_WIDTHS.indexOf(width) >= 0) {
              await page.screenshot({ path: path.join(OUT, `${slug}-${width}-${theme}.png`) });
              results.push(`SHOT ${slug}-${width}-${theme}.png`);
              await menuShot(page, note, `${slug}-menu-${width}-${theme}.png`);
              results.push(`SHOT ${slug}-menu-${width}-${theme}.png`);
            }
            if (width === 1280) {
              await withMenu(page, () => checkSeparator(page, results, note));
              await checkParts(page, results, file === 'shell.html' ? 1 : 0, note);
              await checkCodespaces(page, results, note);
              await checkDrawerStructure(page, results, note, file === 'shell.html');
              await checkHighlights(page, results, file === 'shell.html' ? null : 'Overview', note);
              await checkBackToTop(page, results, note);
            }
            if (width === 390) {
              await checkMenuBehaviour(page, results, note, file === 'shell.html');
              await checkDrawerStructure(page, results, `${note} menu open`, file === 'shell.html');
            }
            if (width === 1280 || width === 1440 || width === 1600) {
              await checkFooterClearance(page, results, width, theme, file, note);
            }
            if (errors.length) {
              results.push(`FAIL console/page errors (${note}): ${errors.join(' | ')}`);
            } else results.push(`PASS no console/page errors (${note})`);
          } finally {
            await context.close();
          }
        }
      }
    }

    // Smooth scrolling (motion allowed) must still land at the top.
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'no-preference'
    });
    try {
      const page = await context.newPage();
      await page.goto(urlFor('shell.html', 'light'), { waitUntil: 'load' });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(150);
      await page.locator('button.zi-totop').click();
      await page.waitForFunction(() => window.scrollY < 2, null, { timeout: 6000 }).catch(() => {});
      const y = await page.evaluate(() => window.scrollY);
      results.push(y < 2 ? `PASS smooth back-to-top click scrollY=${y}`
        : `FAIL smooth back-to-top click scrollY=${y}`);
    } finally {
      await context.close();
    }

    if (fs.existsSync(path.join(ROOT, 'public'))) {
      // Keep the integrator's raw-segment / about.html key behaviour covered.
      const aboutContext = await browser.newContext({
        viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce'
      });
      try {
        const aboutPage = await aboutContext.newPage();
        await aboutPage.goto(urlForPublic('system-design/about.html', 'light'), { waitUntil: 'load' });
        await aboutPage.waitForTimeout(200);
        await checkHighlights(aboutPage, results, 'How to read this book',
          'system-design/about.html (about.html -> howto, raw path segment)');
        await checkBuiltPage(aboutPage, results, 'system-design/about.html');
      } finally {
        await aboutContext.close();
      }

      // URL to Pixels calls its contents section #rail.
      const u2pContext = await browser.newContext({
        viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce'
      });
      try {
        const u2p = await u2pContext.newPage();
        await u2p.goto(urlForPublic('url-to-pixels/index.html', 'light'), { waitUntil: 'load' });
        await u2p.waitForTimeout(200);
        await checkHighlights(u2p, results, 'Overview', 'U2P top');
        await u2p.evaluate(() => document.getElementById('rail').scrollIntoView({ block: 'start' }));
        await u2p.waitForTimeout(300);
        await checkHighlights(u2p, results, 'Contents', 'U2P at #rail');
        await u2p.goto(`${urlForPublic('url-to-pixels/index.html', 'light')}#sources`, { waitUntil: 'load' });
        await u2p.waitForTimeout(300);
        await checkHighlights(u2p, results, 'Sources', 'U2P with #sources in URL');
        await checkBuiltPage(u2p, results, 'url-to-pixels/index.html');
      } finally {
        await u2pContext.close();
      }

      // Reading-line highlights on book homes.
      const homes = [
        // R2: the AI home now has the same #contents part cards as the other books.
        ['ai-engineering/index.html', 'contents', 'Contents'],
        ['system-design/index.html', 'contents', 'Contents'],
        ['sql-and-nosql/index.html', 'contents', 'Contents'],
        ['authentication-and-security/index.html', 'contents', 'Contents']
      ];
      for (const home of homes) {
        const homeContext = await browser.newContext({
          viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce'
        });
        try {
          const page = await homeContext.newPage();
          await page.goto(urlForPublic(home[0], 'light'), { waitUntil: 'load' });
          await page.waitForTimeout(200);
          await checkHighlights(page, results, 'Overview', `${home[0]} top`);
          for (const align of ['center', 'start']) {
            await page.evaluate((args) => document.getElementById(args[0]).scrollIntoView({ block: args[1] }),
              [home[1], align]);
            await page.waitForTimeout(300);
            await checkHighlights(page, results, home[2], `${home[0]} #${home[1]} ${align}`);
          }
          await checkBuiltPage(page, results, home[0]);
        } finally {
          await homeContext.close();
        }
      }
      // R3: "How to read this book" is its own page in every book now; the AI
      // one highlights that item from its top.
      for (const about of ['ai-engineering/about.html', 'system-design/about.html']) {
        const aboutContext = await browser.newContext({
          viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce'
        });
        try {
          const page = await aboutContext.newPage();
          await page.goto(urlForPublic(about, 'light'), { waitUntil: 'load' });
          await page.waitForTimeout(200);
          await checkHighlights(page, results, 'How to read this book', `${about} top`);
        } finally {
          await aboutContext.close();
        }
      }

      // Real chapter pages: footer clearance, menu structure and screenshots.
      for (const pair of [['ai-ch12', 'ai-engineering/chapters/12-embeddings.html'],
                          ['sd-ch22', 'system-design/caching.html']]) {
        const name = pair[0], file = pair[1];
        for (const theme of THEMES) {
          const footerContext = await browser.newContext({
            viewport: { width: 1280, height: 900 }, colorScheme: theme, reducedMotion: 'reduce'
          });
          try {
            const page = await footerContext.newPage();
            await page.goto(urlForPublic(file, theme), { waitUntil: 'load' });
            await checkFooterClearance(page, results, 1280, theme, file, `${name} footer`);
          } finally {
            await footerContext.close();
          }
          const drawerContext = await browser.newContext({
            viewport: { width: 390, height: 844 }, colorScheme: theme, reducedMotion: 'reduce'
          });
          try {
            const page = await drawerContext.newPage();
            await page.goto(urlForPublic(file, theme), { waitUntil: 'load' });
            await menuShot(page, `${name} 390 ${theme}`, `${name}-menu-390-${theme}.png`);
            results.push(`SHOT ${name}-menu-390-${theme}.png`);
            await page.locator('[data-zi-drawer-open]').first().click();
            await page.locator('#zi-drawer').waitFor({ state: 'visible' });
            await checkDrawerStructure(page, results, `${name} menu 390 ${theme}`, true);
          } finally {
            await drawerContext.close();
          }
        }
      }
      if (FIXTURES_ONLY) {
        results.push('SKIP NAV6 built-site checks: --fixtures-only');
      } else {
        await checkCrossBookTheme(browser, results);
        await checkBookHomes(browser, results);
      }
    } else {
      results.push(FIXTURES_ONLY
        ? 'SKIP built-page checks: --fixtures-only'
        : 'SKIP built-page checks: public/ has not been built yet');
    }
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* temp dir */ }
  }

  fs.writeFileSync(LOG, results.join('\n') + '\n');
  const failures = results.filter((line) => line.startsWith('FAIL'));
  // NAV6 diagnostics first: a buried FAIL in a long matrix is hard to report.
  if (failures.length) console.log(`FAILURES (${failures.length}):\n${failures.slice(0, 60).join('\n')}`);
  console.log(results.slice(-20).join('\n'));
  console.log(`check-shell: ${results.length} results, ${failures.length} failures; log ${LOG}`);
  if (failures.length) process.exitCode = 1;
}

main().catch((err) => { console.error(`check-shell: ${err.stack || err.message}`); process.exitCode = 1; });
