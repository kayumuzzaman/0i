#!/usr/bin/env node
// URL to Pixels check: open the one-page book in Chromium at a desktop and a phone width and step
// through it. Every one of the 24 stages (#s01 to #s24) is opened by its anchor and must be shown;
// every tab is pressed and must show its own panel and hide the others; both reading levels are
// chosen; the enlarged chart opens and closes. Like page-check.mjs it fails on a console error, an
// uncaught error, a failed request or a page that scrolls sideways at the phone width.
//
// Usage: node scripts/build-site.mjs && node scripts/pixels-check.mjs
//
// Serves public/ at http://127.0.0.1:8144/0i/ from this process and uses the Playwright install of
// the AI Engineering site tests, as page-check.mjs and offline.mjs do.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const SITE_TESTS = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules');
const PORT = Number(process.env.PIXELS_CHECK_PORT || 8144);
const PAGE = `http://127.0.0.1:${PORT}/0i/url-to-pixels/index.html`;
const WIDTHS = [
  { name: 'desktop', viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false },
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400).end(); return; }
  if (!rel.startsWith('/0i/')) { res.writeHead(404).end(); return; }
  rel = rel.slice(4);
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }).end(data);
  });
});
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const problems = [];
const fail = (where, what) => { problems.push(`${where}: ${what}`); console.error(`FAIL ${where}: ${what}`); };
const { chromium } = await import(pathToFileURL(path.join(SITE_TESTS, '@playwright', 'test', 'index.mjs')).href);
const browser = await chromium.launch({ headless: true });

for (const width of WIDTHS) {
  const where = `url-to-pixels (${width.name})`;
  const context = await browser.newContext({ viewport: width.viewport, isMobile: width.isMobile, hasTouch: width.hasTouch, reducedMotion: 'reduce' });
  const tab = await context.newPage();
  tab.on('console', (msg) => { if (msg.type() === 'error') fail(where, `console error: ${msg.text().slice(0, 300)}`); });
  tab.on('pageerror', (err) => fail(where, `uncaught error: ${String(err && err.message || err).slice(0, 300)}`));
  tab.on('requestfailed', (req) => fail(where, `request failed: ${req.url()}`));
  tab.on('response', (r) => { if (r.status() >= 400) fail(where, `HTTP ${r.status()} for ${r.url()}`); });
  await tab.goto(PAGE, { waitUntil: 'load' });

  // The 24 stages, in order, each opened by its anchor as the search index links to it.
  const stages = await tab.$$eval('section.stage[id^="s"]', (all) => all.map((s) => s.id));
  if (stages.length !== 24) fail(where, `expected 24 stages, found ${stages.length}`);
  for (const id of stages) {
    await tab.goto(`${PAGE}#${id}`);
    const shown = await tab.locator(`#${id}`).isVisible();
    const top = await tab.$eval(`#${id}`, (el) => el.getBoundingClientRect().top);
    if (!shown || top < -5 || top > width.viewport.height) fail(where, `stage #${id} is not on screen after opening its anchor (top ${Math.round(top)})`);
  }

  // Every tab shows its own panel and hides its siblings.
  const tabIds = await tab.$$eval('[role="tab"]', (all) => all.map((t) => t.id));
  if (!tabIds.length) fail(where, 'no tabs found');
  for (const id of tabIds) {
    const t = tab.locator(`#${id}`);
    await t.scrollIntoViewIfNeeded();
    await t.click();
    const state = await tab.$eval(`#${id}`, (el) => {
      const panel = document.getElementById(el.getAttribute('aria-controls'));
      const siblings = [...el.closest('[role="tablist"]').querySelectorAll('[role="tab"]')].filter((x) => x !== el);
      return { selected: el.getAttribute('aria-selected'), panelHidden: !panel || panel.hidden,
        othersShown: siblings.filter((x) => { const p = document.getElementById(x.getAttribute('aria-controls')); return p && !p.hidden; }).length };
    });
    if (state.selected !== 'true' || state.panelHidden || state.othersShown) fail(where, `tab #${id}: ${JSON.stringify(state)}`);
  }

  // Both reading levels.
  for (const id of ['lvl-plain', 'lvl-full']) {
    await tab.locator(`#${id}`).click();
    if ((await tab.getAttribute(`#${id}`, 'aria-pressed')) !== 'true') fail(where, `#${id} is not pressed after a click`);
  }

  // The enlarged chart opens and closes.
  const enlarge = tab.locator('[data-fig-enlarge]').first();
  if (!(await enlarge.count())) fail(where, 'no enlarge button found');
  else {
    await enlarge.scrollIntoViewIfNeeded();
    await enlarge.click();
    const dialog = tab.locator('#fig-enlarge-dialog');
    if (!(await dialog.isVisible())) fail(where, 'the enlarged chart did not open');
    await tab.locator('[data-fig-enlarge-close]').click();
    if (await dialog.isVisible()) fail(where, 'the enlarged chart did not close');
  }

  const sideways = await tab.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (width.isMobile && sideways > 1) fail(where, `the page scrolls sideways by ${sideways}px`);
  console.log(`${where}: ${stages.length} stages, ${tabIds.length} tabs, reading levels and the chart checked`);
  await context.close();
}

await browser.close();
server.close();
if (problems.length) {
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
