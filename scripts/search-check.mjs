#!/usr/bin/env node
/*
 * NAV3 search gates.
 *
 *   node scripts/search-check.mjs            # checks (a)-(e), PASS/FAIL lines
 *   node scripts/search-check.mjs --shots    # capture fixture screenshots only
 *
 * Serves public/ at /0i/ plus the fixture at
 * /0i/scripts/fixtures/search.html. Playwright and the server are
 * always closed on exit. ZI_PORT overrides the port (default 8720).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const IDX = path.join(PUBLIC, 'search-index');
const FIXTURE = path.join(ROOT, 'scripts', 'fixtures', 'search.html');
const SITE_TESTS = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules');
// Screenshots go outside the repository (override with ZI_SEARCH_SHOTS).
const SHOTS = process.env.ZI_SEARCH_SHOTS || path.join(os.tmpdir(), 'zi-search-check');
const PORT = Number(process.env.ZI_PORT || 8720);
const PREFIX = '/0i/';
const FIXTURE_URL = `http://127.0.0.1:${PORT}${PREFIX}scripts/fixtures/search.html`;
const BOOK_IDS = ['ai-engineering', 'system-design', 'sql-and-nosql', 'authentication-and-security', 'url-to-pixels'];
const NODE_IDS = BOOK_IDS.filter((b) => b !== 'ai-engineering' && b !== 'url-to-pixels');
const ARGS = process.argv.slice(2);
const SHOTS_ONLY = ARGS.includes('--shots');
// R3/R6/R7 (D6): these pages no longer exist. Legacy entries that pointed at
// them are intentionally absent from the new index, so they are not gaps.
const REMOVED_PAGES = new Set([
  'ai-engineering/paths.html',
  'ai-engineering/search.html',
  'search.html',
]);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
};

let failures = 0;
let browser = null;   // set by main(); used by the small context helpers
function pass(name, detail = '') {
  console.log(`PASS  ${name}`);
  if (detail) console.log(`      ${detail}`);
}
function fail(name, detail = '') {
  failures += 1;
  console.log(`FAIL  ${name}`);
  if (detail) console.log(`      ${detail}`);
}
const gzip = (s) => zlib.gzipSync(Buffer.from(s), { level: 9 }).length;
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(IDX, rel), 'utf8'));
const allRecords = () => BOOK_IDS.flatMap((b) => [
  ...readJson(`${b}.json`), ...readJson(`${b}-steps.json`),
]);

function makeServer() {
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
    catch { res.writeHead(400).end('bad request'); return; }
    if (!pathname.startsWith(PREFIX)) { res.writeHead(404).end('not found'); return; }
    const rel = pathname.slice(PREFIX.length);
    const base = rel.startsWith('scripts/fixtures/') ? ROOT : PUBLIC;
    const file = path.resolve(base, rel);
    if ((base === PUBLIC && file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) ||
        (base === ROOT && !file.startsWith(path.join(ROOT, 'scripts', 'fixtures') + path.sep))) {
      res.writeHead(403).end('forbidden'); return;
    }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

/* ---------------------------------------------------------------- (a) legacy */

function loadGlobal(rel, name) {
  const src = fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: rel });
  return sandbox.window[name] !== undefined ? sandbox.window[name] : sandbox[name];
}

function checkLegacy() {
  const old = [];
  for (const b of NODE_IDS) {
    for (const e of loadGlobal(`${b}/assets/search-index.js`, 'BOOK_INDEX')) {
      old.push({ book: b, title: e.t, url: `${b}/${e.u}` });
    }
  }
  const ai = loadGlobal('ai-engineering/assets/data/search-data.js', 'SEARCH_DATA');
  for (const e of ai.entries) {
    old.push({ book: 'ai-engineering', title: e.title, section: e.section, url: `ai-engineering/${e.url}` });
  }
  const newByKey = new Map();
  for (const r of allRecords()) {
    const key = `${r.book}|${r.url}`;
    if (!newByKey.has(key)) newByKey.set(key, []);
    newByKey.get(key).push(r);
  }
  let exact = 0, retitled = 0;
  const missing = [];
  for (const o of old) {
    if (REMOVED_PAGES.has(o.url.split('#')[0].split('?')[0])) continue;
    const candidates = newByKey.get(`${o.book}|${o.url}`) || [];
    if (candidates.some((r) => r.title === o.title)) { exact += 1; continue; }
    // Hashed AI entries are indexed under the section heading; the old
    // chapter-level title is kept in `oldTitle` by the builder.
    if (candidates.some((r) => r.oldTitle === o.title || (o.section && r.title === o.section))) {
      retitled += 1; continue;
    }
    missing.push(o);
  }
  const detail = `${old.length} old records: ${exact} exact title+URL, ${retitled} retitled-but-present, ${missing.length} missing`;
  if (missing.length) fail('(a) legacy index coverage', `${detail}\n      first missing: ${JSON.stringify(missing.slice(0, 5))}`);
  else pass('(a) legacy index coverage', detail);
}

/* ------------------------------------------------------------------ (b) URLs */

function checkUrls() {
  const records = [...readJson('books.json'), ...allRecords()];
  const cache = new Map();
  let files = 0, fragments = 0, fragmentOk = 0;
  const bad = [];
  for (const r of records) {
    const [withQuery, hash] = r.url.split('#');
    const fileRel = withQuery.split('?')[0];
    if (/^https?:\/\//i.test(fileRel)) { bad.push(`${r.url}: external URL`); continue; }
    const file = path.resolve(PUBLIC, fileRel);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file)) { bad.push(`${r.url}: file missing`); continue; }
    files += 1;
    if (!hash) continue;
    fragments += 1;
    if (!cache.has(fileRel)) cache.set(fileRel, fs.readFileSync(file, 'utf8'));
    const html = cache.get(fileRel);
    if (html.includes(`id="${hash}"`) || html.includes(`id='${hash}'`) || html.includes(`name="${hash}"`)) fragmentOk += 1;
    else bad.push(`${r.url}: #${hash} missing`);
  }
  const detail = `${records.length} records: ${files} files resolve, ${fragmentOk}/${fragments} fragments resolve, ${bad.length} fail`;
  if (bad.length) fail('(b) every index URL resolves', `${detail}\n      first failures: ${bad.slice(0, 5).join(', ')}`);
  else pass('(b) every index URL resolves', detail);
}

/* ------------------------------------------------------------- (c) step links */

function pickSteps(records, count) {
  const pool = records.filter((r) => r.step && r.of && r.url.includes('?step='))
    .sort((a, b) => a.url.localeCompare(b.url) || a.step - b.step);
  let seed = 20261126;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
  const picked = [];
  const seen = new Set();
  while (picked.length < count && picked.length < pool.length) {
    const i = Math.floor(rand() * pool.length);
    if (seen.has(i)) continue;
    seen.add(i); picked.push(pool[i]);
  }
  return { pool, picked };
}

async function checkStepLinks() {
  const { pool, picked } = pickSteps(allRecords(), 20);
  const context = await browserContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const bad = [];
  try {
    for (const r of picked) {
      await page.goto(`http://127.0.0.1:${PORT}${PREFIX}${r.url}`, { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction(() => !!document.querySelector('figure[data-player][data-zi-step-deeplink]'), null, { timeout: 20000 });
      const got = await page.evaluate(() => {
        const fig = document.querySelector('figure[data-player][data-zi-step-deeplink]');
        const range = fig.querySelector('input[type="range"]');
        const label = fig.querySelector('[data-zi-step-label]');
        const sticky = document.querySelector('.zi-bar, .zi-top');
        const headerBottom = sticky && sticky.getBoundingClientRect().top <= 2 ? sticky.getBoundingClientRect().bottom : 0;
        // The index numbers globally across scenes; compute the local step
        // the player should have reached for that global number.
        const lengths = [...fig.querySelectorAll('ol.steps')].map((ol) => ol.querySelectorAll('li').length);
        const total = lengths.reduce((a, b) => a + b, 0) || 1;
        const wanted = Math.max(1, Math.min(Number(fig.getAttribute('data-zi-step-deeplink')), total));
        let acc = 0, local = wanted;
        for (let k = 0; k < lengths.length; k += 1) {
          if (wanted <= acc + lengths[k]) { local = wanted - acc; break; }
          acc += lengths[k];
        }
        return {
          id: fig.id, wanted, local,
          value: Number(range.value), max: Number(range.max),
          label: label ? label.textContent.trim() : '',
          top: Math.round(fig.getBoundingClientRect().top), headerBottom: Math.round(headerBottom),
        };
      });
      const hash = r.url.split('#')[1];
      const ok = got.id === hash && got.wanted === r.step && got.value === got.local &&
        got.label.includes(`Step ${got.local} of `) && got.top >= got.headerBottom - 4;
      if (!ok) bad.push(`${r.url} expected step ${r.step} @#${hash}, got ${JSON.stringify(got)}`);
    }
  } finally { await context.close(); }
  const detail = `${picked.length} of ${pool.length} step records opened; ${bad.length} wrong`;
  if (bad.length) fail('(c) 20 step deep links', `${detail}\n      first failures: ${bad.slice(0, 3).join(' | ')}`);
  else pass('(c) 20 step deep links', detail);
}

/* --------------------------------------------------------------- (d) palette */

async function browserContext(options = {}) {
  return browser.newContext({ colorScheme: 'light', ...options });
}
async function themeContext(width, theme) {
  const context = await browserContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    colorScheme: theme, reducedMotion: 'reduce',
  });
  await context.addInitScript((value) => {
    const apply = () => { try { document.documentElement.setAttribute('data-theme', value); } catch (e) {} };
    apply();
    document.addEventListener('DOMContentLoaded', apply);
  }, theme);
  return context;
}
async function ready(page) {
  await page.goto(FIXTURE_URL, { waitUntil: 'load', timeout: 60000 });
  // No index request is allowed at load (review 3): wait only for the hook.
  await page.waitForFunction(() => !!window.__zisearch, null, { timeout: 20000 });
}
async function waitForIndex(page) {
  await page.waitForFunction(() => !!window.__zisearch.state.catalog, null, { timeout: 30000 });
}

async function checkPalette() {
  const context = await browserContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const bad = [];
  let timing = null;
  let navigated = '';
  let cache = null;
  try {
    await ready(page);
    await page.keyboard.press('Control+K');
    await waitForIndex(page);
    const opened = await page.evaluate(() => {
      const overlay = document.getElementById('zis-overlay');
      const dialog = document.getElementById('zis-dialog');
      const labelId = dialog.getAttribute('aria-labelledby');
      const name = labelId && document.getElementById(labelId);
      return {
        open: !overlay.hidden,
        name: name ? name.textContent.trim() : '',
        expanded: document.getElementById('zis-q').getAttribute('aria-expanded'),
      };
    });
    if (!opened.open || !opened.name || opened.expanded !== 'true') bad.push(`Ctrl K did not open a named dialog: ${JSON.stringify(opened)}`);
    const focused = await page.evaluate(() => document.activeElement === document.getElementById('zis-q'));
    if (!focused) bad.push('input was not focused on open');

    await page.keyboard.type('cache');
    await page.waitForFunction(() => document.querySelectorAll('#zis-results .zis-row').length > 0, null, { timeout: 20000 });
    cache = await page.evaluate(() => ({
      rows: document.querySelectorAll('#zis-results .zis-row').length,
      text: document.getElementById('zis-results').textContent,
      count: document.getElementById('zis-count').textContent,
    }));
    if (!cache.rows || !/cache/i.test(cache.text)) bad.push(`"cache" found nothing: ${JSON.stringify(cache).slice(0, 200)}`);

    await page.evaluate(() => window.__zisearch.loadAll());
    timing = await page.evaluate(() => {
      const b = window.__zisearch.benchmark();
      const queries = ['cache', 'embedding', 'token', 'lru', 'cache stampede', 'password'];
      const render = [];
      for (const q of queries) {
        const t0 = performance.now();
        window.__zisearch.setQuery(q);
        render.push(performance.now() - t0);
      }
      return { b, renderMax: +Math.max(...render).toFixed(2), records: window.__zisearch.state.records.length };
    });
    if (timing.b.max >= 30 || timing.renderMax >= 30) bad.push(`slow keystroke: ${JSON.stringify(timing)}`);

    const dest = await page.evaluate(() => {
      const r = window.__zisearch.state.options[window.__zisearch.state.activeIndex];
      return r ? r.url : '';
    });
    const expectedUrl = new URL(dest, `http://127.0.0.1:${PORT}${PREFIX}`).href;
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }),
      page.keyboard.press('Enter'),
    ]);
    navigated = page.url();
    if (navigated !== expectedUrl) bad.push(`Enter went to ${navigated}, expected ${expectedUrl}`);

    await ready(page);
    await page.keyboard.press('/');
    await waitForIndex(page);
    const slashOpen = await page.evaluate(() => !document.getElementById('zis-overlay').hidden);
    if (!slashOpen) bad.push('/ did not open the palette');
    await page.keyboard.type('embedding');
    await page.waitForFunction(() => document.querySelectorAll('#zis-results .zis-row').length > 0, null, { timeout: 20000 });
    const embed = await page.evaluate(() => document.getElementById('zis-results').textContent);
    if (!/embed/i.test(embed)) bad.push('"embedding" found no matching rows');

    const dest2 = await page.evaluate(() => {
      const r = window.__zisearch.state.options[window.__zisearch.state.activeIndex];
      return r ? r.url : '';
    });
    const expectedUrl2 = new URL(dest2, `http://127.0.0.1:${PORT}${PREFIX}`).href;
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }),
      page.keyboard.press('Enter'),
    ]);
    if (page.url() !== expectedUrl2) bad.push(`Enter after / went to ${page.url()}, expected ${expectedUrl2}`);

  } finally { await context.close(); }
  const detail = `Ctrl K + / open, "cache"=${cache.rows || 0} rows, "embedding" found, Enter → ${navigated.split('/').pop()}; benchmark ${timing ? timing.b.avg + ' ms avg / ' + timing.b.max + ' ms max, render max ' + timing.renderMax + ' ms over ' + timing.records + ' records' : 'n/a'}`;
  if (bad.length) fail('(d) palette keyboard, results and speed', `${detail}\n      failures: ${bad.slice(0, 4).join(' | ')}`);
  else pass('(d) palette keyboard, results and speed', detail);
}

/* ------------------------------------------------- (g) file:// / no load fetch */

async function checkFileMode() {
  const context = await browserContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const files = [
    path.join(PUBLIC, 'system-design', 'index.html'),
    path.join(PUBLIC, 'ai-engineering', 'chapters', '05-sampling-and-the-context-window.html'),
  ];
  const bad = [];
  let checked = 0;
  try {
    for (const file of files) {
      const page = await context.newPage();
      const messages = [];
      page.on('console', (m) => messages.push(`${m.type()}: ${m.text()}`));
      page.on('pageerror', (e) => messages.push(`pageerror: ${e.message}`));
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 60000 });
      await page.waitForTimeout(400);
      if (messages.length) bad.push(`${path.relative(PUBLIC, file)}: ${messages.slice(0, 3).join(' | ')}`);
      await page.evaluate(() => window.__zisearch.open());
      await waitForIndex(page);
      await page.evaluate(() => window.__zisearch.setQuery('cach'));
      await page.waitForFunction(() => document.querySelectorAll('#zis-results .zis-row').length > 0, null, { timeout: 30000 });
      const rows = await page.evaluate(() => document.querySelectorAll('#zis-results .zis-row').length);
      if (!rows) bad.push(`${path.relative(PUBLIC, file)}: no results for "cach"`);
      checked += 1;
      await page.close();
    }
  } finally { await context.close(); }
  const detail = `${checked} file:// pages: zero console messages at load, "cach" returned rows`;
  if (bad.length) fail('(g) file:// load and search', `${detail}; ${bad.length} problem(s)\n      ${bad.slice(0, 3).join('\n      ')}`);
  else pass('(g) file:// load and search', detail);
}

/* --------------------------------------------- (h) review-1 presentation flags */

async function checkFlags() {
  const context = await browserContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const bad = [];
  try {
    await ready(page);
    await page.evaluate(() => window.__zisearch.open());
    await waitForIndex(page);
    await page.evaluate(() => window.__zisearch.loadAll());
    const shorts = Object.fromEntries(readJson('catalog.json').books.map((b) => [b.id, b.short]));
    const header = await page.evaluate(() => {
      const dialog = document.getElementById('zis-dialog');
      const pill = document.querySelector('.zis-inputpill');
      const clear = document.getElementById('zis-clear');
      return {
        headChildren: document.querySelector('.zis-head').children.length,
        clearName: clear.getAttribute('aria-label'),
        clearHidden: clear.hidden,
        clearInPill: !!clear.closest('.zis-inputpill'),
        iconInPill: !!pill && !!pill.querySelector('.zis-search-ico'),
        pillRadius: pill ? parseFloat(getComputedStyle(pill).borderTopLeftRadius) : 0,
        inputOutline: getComputedStyle(document.getElementById('zis-q')).outlineStyle,
        closeName: document.getElementById('zis-close').getAttribute('aria-label'),
        closes: dialog.querySelectorAll('[aria-label="Close search"]').length,
        shortcutChips: [...dialog.querySelectorAll('kbd, .zis-kbd')].filter((el) => /⌘K|Ctrl K/.test(el.textContent)).length,
      };
    });
    if (header.headChildren !== 2) bad.push(`header has ${header.headChildren} children, expected pill + close`);
    if (header.clearName !== 'Clear search' || !header.clearHidden || !header.clearInPill ||
        !header.iconInPill || header.pillRadius < 14 || header.inputOutline !== 'none') {
      bad.push(`input pill / clear: ${JSON.stringify(header)}`);
    }
    if (header.closeName !== 'Close search' || header.closes !== 1) bad.push(`close control: ${JSON.stringify(header)}`);
    if (header.shortcutChips) bad.push(`dialog still has a shortcut chip: ${header.shortcutChips}`);

    const solo = await page.evaluate(() => ({
      accents: document.querySelectorAll('#zis-results .zis-accent').length,
      svgIcons: document.querySelectorAll('#zis-results .zis-icon svg.zis-kind').length,
      glyphIcons: [...document.querySelectorAll('#zis-results .zis-icon')]
        .filter((el) => !el.querySelector('svg') && !el.querySelector('.zis-stepno')).length,
    }));
    if (solo.accents || !solo.svgIcons || solo.glyphIcons) bad.push(`book scope icons: ${JSON.stringify(solo)}`);

    await page.evaluate(() => { window.__zisearch.setScope('all'); window.__zisearch.setQuery('cache'); });
    const all = await page.evaluate((shortMap) => {
      const rows = [...document.querySelectorAll('#zis-results .zis-row')];
      const accents = rows.map((r) => {
        const dot = r.querySelector('.zis-accent');
        return dot ? getComputedStyle(dot).backgroundColor : '';
      }).filter(Boolean);
      const crumbs = rows.filter((r) => r.dataset.book).map((r) => ({
        book: r.dataset.book, crumb: r.querySelector('.zis-crumb').textContent.trim(),
      }));
      return {
        accents: [...new Set(accents)],
        badCrumbs: crumbs.filter((c) => !c.crumb.startsWith((shortMap[c.book] || c.book) + ' · ')),
        lore: (() => {
          const row = rows.find((r) => r.querySelector('.zis-title').textContent.includes('Lore: safe'));
          const snip = row && row.querySelector('.zis-snippet');
          return snip ? snip.textContent.trim() : '';
        })(),
      };
    }, shorts);
    if (all.accents.length < 2) bad.push(`accent dots are not per book: ${JSON.stringify(all.accents)}`);
    if (all.badCrumbs.length) bad.push(`crumbs missing short book name: ${JSON.stringify(all.badCrumbs.slice(0, 3))}`);
    if (/Capstone, &quot;Lore&quot;|Capstone, "Lore"/.test(all.lore.slice(0, 1400))) bad.push('Lore: safe snippet still repeats the crumb');

    const clearBehaviour = await page.evaluate(() => {
      const q = document.getElementById('zis-q');
      const clear = document.getElementById('zis-clear');
      const wasHidden = clear.hidden;
      clear.click();
      return {
        wasHidden, hiddenAfter: clear.hidden,
        query: window.__zisearch.state.query, focused: document.activeElement === q,
      };
    });
    if (clearBehaviour.wasHidden || !clearBehaviour.hiddenAfter || clearBehaviour.query ||
        !clearBehaviour.focused) bad.push(`smart clear did not keep focus: ${JSON.stringify(clearBehaviour)}`);
    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await page.evaluate(() => ({
      cancel: getComputedStyle(document.querySelector('.zis-cancel')).display,
      esc: getComputedStyle(document.querySelector('.zis-esc')).display,
    }));
    if (phone.cancel === 'none' || phone.esc !== 'none') bad.push(`phone close control: ${JSON.stringify(phone)}`);
  } finally { await context.close(); }
  const detail = 'rounded input pill, smart clear keeps focus, esc/Cancel close, SVG icons, per-book accent, short-name crumbs, clean snippet';
  if (bad.length) fail('(h) review-1 presentation flags', `${detail}; ${bad.length} problem(s)\n      ${bad.slice(0, 4).join('\n      ')}`);
  else pass('(h) review-1 presentation flags', detail);
}

/* ------------------------------------------- (i) review-3 search quality */

async function checkQuality() {
  const context = await browserContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const bad = [];
  const requested = [];
  page.on('request', (r) => {
    if (r.url().includes('search-index/')) requested.push(r.url().split('/').pop().split('?')[0]);
  });
  try {
    await ready(page);
    const cssBefore = await page.evaluate(() => !!document.querySelector('link[data-zis-css]'));
    await page.keyboard.press('Control+K');
    await waitForIndex(page);
    const firstOpenRequests = requested.slice();
    const cssAfter = await page.evaluate(() => !!document.querySelector('link[data-zis-css]'));
    if (cssBefore || !cssAfter) bad.push(`S4 stylesheet injection: before=${cssBefore} after=${cssAfter}`);
    await page.evaluate(() => window.__zisearch.loadAll());

    const allowed = ['catalog.json', 'books.json', 'system-design.json'];
    const extra = firstOpenRequests.filter((f) => !allowed.includes(f));
    if (extra.length) bad.push(`first open fetched other books: ${extra.join(', ')}`);

    const firsts = await page.evaluate(() => {
      const s = window.__zisearch;
      const out = {};
      for (const q of ['cache', 'prompt injection', 'tls handshake', 'cahce', 'jwt vs session', 'sql vs nosql', 'a']) {
        const r = s.search(q, 'all').rows[0];
        out[q] = r ? `${r.kind}:${r.title}` : '(none)';
      }
      return out;
    });
    if (!/^term:cache$|^chapter:Cache/.test(firsts.cache)) bad.push(`cache first: ${firsts.cache}`);
    if (!/prompt injection/i.test(firsts['prompt injection'])) bad.push(`prompt injection first: ${firsts['prompt injection']}`);
    if (!/handshake/i.test(firsts['tls handshake'])) bad.push(`tls handshake first: ${firsts['tls handshake']}`);
    if (firsts.a !== '(none)') bad.push(`stopword "a" matched: ${firsts.a}`);
    if (firsts.cahce === '(none)') bad.push('typo cahce had no recovery');
    if (!/session/i.test(firsts['jwt vs session'])) bad.push(`jwt vs session first: ${firsts['jwt vs session']}`);
    if (!/sql|nosql/i.test(firsts['sql vs nosql'])) bad.push(`sql vs nosql first: ${firsts['sql vs nosql']}`);

    const typo = await page.evaluate(() => {
      window.__zisearch.setQuery('cahce');
      return {
        chip: document.querySelector('.zis-correction')?.textContent.trim() || '',
        value: document.getElementById('zis-q').value,
        rows: document.querySelectorAll('#zis-results .zis-row').length,
      };
    });
    if (!/Showing results for\s+cache/i.test(typo.chip) || typo.value !== 'cahce' || !typo.rows) {
      bad.push(`typo UI: ${JSON.stringify(typo)}`);
    }

    const empty = await page.evaluate(() => {
      window.__zisearch.setScope('all');
      window.__zisearch.setQuery('zzzznotathing');
      return document.querySelector('.zis-empty')?.textContent.trim() || '';
    });
    if (!/check the spelling/.test(empty) || /switch scope/.test(empty)) bad.push(`no-results copy: ${empty}`);

    const more = await page.evaluate(() => {
      window.__zisearch.setQuery('cache');
      const i = window.__zisearch.state.options.findIndex((r) => r._more);
      if (i < 0) return { missing: true };
      window.__zisearch.setActive(i);
      const before = document.querySelectorAll('#zis-results .zis-row').length;
      return { i, before, key: window.__zisearch.state.options[i]._more };
    });
    if (more.missing) bad.push('no Show more row');
    else {
      await page.keyboard.press('Enter');
      const after = await page.evaluate(() => document.querySelectorAll('#zis-results .zis-row').length);
      if (after <= more.before) bad.push(`Show more did not add rows: ${more.before} -> ${after}`);
    }

    const rag = await page.evaluate(() => {
      window.__zisearch.setQuery('rag');
      return {
        first: document.querySelector('.zis-row .zis-title')?.textContent.trim() || '',
        badMarks: [...document.querySelectorAll('mark')].filter((m) =>
          /storage/i.test(m.parentElement?.textContent || '') && /^rag$/i.test(m.textContent)).length,
      };
    });
    if (/file storage and sync/i.test(rag.first) || rag.badMarks) bad.push(`word-boundary highlighting: ${JSON.stringify(rag).slice(0, 180)}`);

    const trigger = await page.evaluate(() => {
      const b = document.querySelector('[data-zi-search]');
      return { name: b.getAttribute('aria-label') || '', kbd: b.querySelector('[data-zi-kbd]')?.textContent.trim() || '' };
    });
    if (!/⌘K|Ctrl K/.test(trigger.name) || !/⌘K|Ctrl K/.test(trigger.kbd)) bad.push(`S5 trigger label: ${JSON.stringify(trigger)}`);
  } finally { await context.close(); }
  const detail = 'ranking (cache / prompt injection / tls handshake), typo recovery, vs queries, stopwords, scope-aware empty copy, Show more, word-boundary highlights, S4 CSS + S5 label';
  if (bad.length) fail('(i) review-3 search quality', `${detail}; ${bad.length} problem(s)\n      ${bad.slice(0, 5).join('\n      ')}`);
  else pass('(i) review-3 search quality', detail);
}

/* ------------------------------------------ (j) lazy first open + quick links */

function checkLazyAndLinks() {
  const gz = (f, ext = 'json') => gzip(fs.readFileSync(path.join(IDX, `${f}.${ext}`), 'utf8'));
  const firstBook = gz('catalog') + gz('books') + gz('system-design') +
    gz('catalog', 'js') + gz('books', 'js') + gz('system-design', 'js');
  const limit = 600 * 1024;
  const src = fs.readFileSync(path.join(ROOT, 'shared', 'search', 'palette.js'), 'utf8');
  const urls = [...src.matchAll(/url: '([^']+)'/g)].map((m) => m[1]);
  const local = urls.filter((u) => !/^https?:/i.test(u));
  const missing = local.filter((u) => !fs.existsSync(path.join(PUBLIC, u.split('#')[0].split('?')[0])));
  const deadNotes = local.filter((u) => /notes\.html/.test(u));
  const deadRemoved = local.filter((u) => REMOVED_PAGES.has(u.split('#')[0].split('?')[0]));
  const problems = [];
  if (firstBook > limit) problems.push(`first-open ${firstBook} B gzip > ${limit}`);
  if (missing.length) problems.push(`dead quick links: ${missing.join(', ')}`);
  if (deadNotes.length) problems.push(`Notes quick links remain: ${deadNotes.join(', ')}`);
  if (deadRemoved.length) problems.push(`removed-page quick links remain: ${deadRemoved.join(', ')}`);
  const detail = `This book first open ${firstBook} B gzip (limit ${limit}); ${local.length} local quick links checked, 0 dead`;
  if (problems.length) fail('(j) lazy first open and live quick links', `${detail}; ${problems.join(' | ')}`);
  else pass('(j) lazy first open and live quick links', detail);
}

/* ------------------------------------------------------------ (f) accessibility */

async function checkA11y() {
  const axe = path.join(SITE_TESTS, '@axe-core', 'playwright', 'dist', 'index.mjs');
  const { AxeBuilder } = await import(pathToFileURL(axe).href);
  const bad = [];
  let scans = 0;
  for (const width of [1280, 390]) {
    for (const theme of ['light', 'dark']) {
      for (const query of ['', 'cache']) {
        const context = await themeContext(width, theme);
        try {
          const page = await context.newPage();
          await ready(page);
          await page.evaluate(() => window.__zisearch.open());
          await waitForIndex(page);
          await page.evaluate((q) => window.__zisearch.setQuery(q), query);
          const result = await new AxeBuilder({ page }).analyze();
          scans += 1;
          for (const v of result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')) {
            bad.push(`${width}/${theme}/${query || 'browse'}: ${v.id} (${v.nodes.length} node(s)) ${v.nodes.slice(0, 2).map((n) => n.html.slice(0, 220)).join(' | ')}`);
          }
        } finally { await context.close(); }
      }
    }
  }
  const detail = `${scans} palette scans (1280/390 × light/dark × browse/results)`;
  if (bad.length) fail('(f) palette axe-core A/AA', `${detail}; ${bad.length} serious/critical\n      ${bad.slice(0, 5).join(' | ')}`);
  else pass('(f) palette axe-core A/AA', `${detail}; 0 serious/critical violations`);
}

/* ------------------------------------------------------------------ (e) size */

function checkSize() {
  const gz = (name, ext) => gzip(fs.readFileSync(path.join(IDX, `${name}.${ext}`), 'utf8'));
  const jsonFirst = gz('catalog', 'json') + gz('books', 'json') +
    Math.max(...BOOK_IDS.map((b) => gz(b, 'json')));
  const jsFirst = gz('catalog', 'js') + gz('books', 'js') +
    Math.max(...BOOK_IDS.map((b) => gz(b, 'js')));
  const first = jsonFirst + jsFirst;   // worst case: both formats counted
  const limit = 300 * 1024;
  const detail = `catalog + books + largest book main = ${jsonFirst} B gzip JSON + ${jsFirst} B gzip .js twins = ${first} B (${Math.round(first / 1024)} KB), limit ${limit} B`;
  if (first > limit) fail('(e) first-open payload', detail);
  else pass('(e) first-open payload', detail);
}

/* -------------------------------------------------------------------- shots */

async function capture(chromium) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const views = [
    { name: 'browse', query: '', scope: 'book' },
    { name: 'results', query: 'cache', scope: 'book' },
    { name: 'steps', query: 'cache', scope: 'book', scrollTo: 'Steps' },
    { name: 'phone', query: 'embedding', scope: 'all' },
  ];
  const overflow = [];
  for (const view of views) {
    for (const width of [1280, 390]) {
      for (const theme of ['light', 'dark']) {
        const context = await themeContext(width, theme);
        try {
          const page = await context.newPage();
          await ready(page);
          await page.evaluate(() => window.__zisearch.open());
          await waitForIndex(page);
          await page.evaluate(() => window.__zisearch.loadAll());
          await page.evaluate((v) => {
            window.__zisearch.setScope(v.scope);
            window.__zisearch.setQuery(v.query);
          }, view);
          if (view.scrollTo) {
            await page.evaluate((label) => {
              const group = [...document.querySelectorAll('.zis-group')].find((g) => g.getAttribute('aria-label') === label);
              const results = document.getElementById('zis-results');
              if (group && results) results.scrollTop = group.offsetTop - results.offsetTop;
            }, view.scrollTo);
          }
          const sw = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
          if (sw.scrollWidth > sw.clientWidth) overflow.push(`${view.name}-${width}-${theme}: ${sw.scrollWidth}>${sw.clientWidth}`);
          const out = path.join(SHOTS, `${view.name}-${width}-${theme}.png`);
          await page.screenshot({ path: out });
          console.log(`shot  ${path.basename(out)}  scrollWidth=${sw.scrollWidth} clientWidth=${sw.clientWidth}`);
        } finally { await context.close(); }
      }
    }
  }
  if (overflow.length) fail('screenshots: no sideways scroll', overflow.join(', '));
  else pass('screenshots: no sideways scroll', `${views.length * 4} captures in ${SHOTS}`);
}

/* --------------------------------------------------------------------- main */

async function main() {
  if (!fs.existsSync(PUBLIC) || !fs.existsSync(IDX)) {
    throw new Error('public/search-index does not exist; run make site first');
  }
  if (!fs.existsSync(FIXTURE)) throw new Error(`missing fixture: ${FIXTURE}`);
  const pw = path.join(SITE_TESTS, '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);
  const server = await makeServer();
  try {
    browser = await chromium.launch({ headless: true });
    if (SHOTS_ONLY) await capture();
    else {
      checkLegacy();
      checkUrls();
      await checkStepLinks();
      await checkPalette();
      checkSize();
      await checkFileMode();
      await checkFlags();
      await checkQuality();
      checkLazyAndLinks();
      await checkA11y();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  console.log(`search-check: ${failures} failure(s)`);
  if (failures) process.exitCode = 1;
  else console.log('search-check: all gates passed.');
}

main().catch((err) => { console.error(`search-check: ${err.message}`); process.exit(1); });
