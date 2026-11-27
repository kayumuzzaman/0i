#!/usr/bin/env node
// NAV3 top-bar gate: pages that emit the new .zi-bar must keep it on one row,
// inside the viewport, with a 44px brand, a 0i link to the site root, a book
// link to that book's home and a working five-book drawer. Pages that have not
// switched yet are detected and keep the UI2 overflow/overlap/brand checks.
//
// Usage: ZI_PORT=<port> node scripts/topbar.mjs
//
// Serves public/ (plus scripts/fixtures/ under /0i/__fixtures/) from
// this process and closes the server and browser on exit. Playwright 1.65.0 is
// imported from the AI site tests' install; no new dependency is added.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeServer, PREFIX, PUBLIC, ROOT } from './fixtures/server.mjs';

const SITE_TESTS = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules');
const PORT = Number(process.env.ZI_PORT || 8700);
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ['light', 'dark'];
// slug, page, expected book home (null on home), fixture flag
const PAGES = [
  ['system-design', 'system-design/index.html', 'system-design', false],
  ['system-design', 'system-design/journey-of-a-request.html', 'system-design', false],
  ['authentication-and-security', 'authentication-and-security/index.html', 'authentication-and-security', false],
  ['authentication-and-security', 'authentication-and-security/sessions.html', 'authentication-and-security', false],
  ['sql-and-nosql', 'sql-and-nosql/index.html', 'sql-and-nosql', false],
  ['sql-and-nosql', 'sql-and-nosql/joins.html', 'sql-and-nosql', false],
  ['home', 'index.html', null, false],
  ['ai-engineering', 'ai-engineering/index.html', 'ai-engineering', false],
  ['url-to-pixels', 'url-to-pixels/index.html', 'url-to-pixels', false],
  ['fixture-book', '__fixtures/bar.html', 'system-design', true],
  ['fixture-ai', '__fixtures/bar-ai.html', 'ai-engineering', true],
  ['fixture-home', '__fixtures/bar-home.html', null, true],
];
const BOOK_SLUGS = [
  'ai-engineering', 'system-design', 'sql-and-nosql',
  'authentication-and-security', 'url-to-pixels',
];

function inspect(options) {
  const expectedBook = options.expectedBook;
  const rootPrefix = options.prefix;
  const bar = document.querySelector('.zi-bar[data-zi-bar]') ||
    document.querySelector('.zi-bar') || document.querySelector('.zi-top');
  if (!bar) return { missing: true };
  const kind = bar.classList.contains('zi-bar') ? 'new' : 'old';
  const kids = Array.prototype.slice.call(bar.children).filter((el) => {
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && box.width > 0 && box.height > 0;
  });
  const overflow = [];
  kids.forEach((el) => {
    const cs = getComputedStyle(el);
    if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) return;
    overflow.push({
      el: el.tagName.toLowerCase() + '.' + (el.className || ''),
      text: (el.textContent || '').trim().slice(0, 40),
      scrollW: el.scrollWidth, clientW: el.clientWidth,
      ellipsized: cs.textOverflow === 'ellipsis',
    });
  });
  const overlaps = [];
  for (let i = 0; i < kids.length; i += 1) {
    for (let j = i + 1; j < kids.length; j += 1) {
      const a = kids[i].getBoundingClientRect();
      const b = kids[j].getBoundingClientRect();
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 1 && h > 1) {
        overlaps.push({
          a: kids[i].tagName.toLowerCase() + '.' + kids[i].className,
          b: kids[j].tagName.toLowerCase() + '.' + kids[j].className,
          width: Math.round(w * 10) / 10,
          height: Math.round(h * 10) / 10,
        });
      }
    }
  }
  const brand = bar.querySelector('.zi-brand');
  const brandBox = brand ? brand.getBoundingClientRect() : null;
  const centers = kids.map((el) => {
    const r = el.getBoundingClientRect();
    return r.top + r.height / 2;
  });
  const barBox = bar.getBoundingClientRect();
  const newBar = kind === 'new';
  const bookLink = newBar ? bar.querySelector('.zi-bar-book') : null;
  const rootHref = newBar && brand ? brand.getAttribute('href') : null;
  const bookHref = bookLink ? bookLink.getAttribute('href') : null;

  function resolves(href, expected) {
    if (!href) return false;
    try {
      const url = new URL(href, location.href);
      if (url.origin !== location.origin) return false;
      const path = url.pathname.replace(/\/+$/, '');
      const wanted = new URL(expected, location.href).pathname.replace(/\/+$/, '');
      return path === wanted || path === wanted + '/index.html';
    } catch (e) { return false; }
  }

  return {
    kind,
    overflow, overlaps,
    brand: brandBox ? { w: brandBox.width, h: brandBox.height } : null,
    pageWidth: { scroll: document.documentElement.scrollWidth, inner: window.innerWidth },
    oneRow: centers.length ? Math.max(...centers) - Math.min(...centers) <= 8 : true,
    barHeight: Math.round(barBox.height),
    rootOk: !newBar ? null : resolves(rootHref, rootPrefix),
    bookOk: !newBar ? null : (expectedBook ? resolves(bookHref, rootPrefix + expectedBook + '/') : !bookHref),
    bookPresent: !!bookLink,
    hasDrawer: newBar && !!document.querySelector('#zi-drawer'),
  };
}

async function initTheme(context, theme) {
  await context.addInitScript((value) => {
    try {
      window.localStorage.setItem('book-theme', value);
      window.localStorage.setItem('aieb:v1', JSON.stringify({
        v: 1, lang: 'ts', theme: value, path: 'core', github: null, done: {},
      }));
    } catch (e) { /* storage disabled: the attribute below still applies */ }
    const apply = () => {
      try { document.documentElement.setAttribute('data-theme', value); } catch (e) { /* not parsed yet */ }
    };
    apply();
    document.addEventListener('DOMContentLoaded', apply);
  }, theme);
}

// The new drawer must open, name the five books, trap focus, close on Escape
// and on a scrim click, and send focus back to its opener.
async function checkDrawer(tab, tag, problems, width) {
  const opener = tab.locator('[data-zi-drawer-open]').first();
  const drawer = tab.locator('#zi-drawer');
  await opener.click();
  if (!(await drawer.isVisible())) problems.push(`${tag}: drawer did not open`);
  if ((await opener.getAttribute('aria-expanded')) !== 'true') problems.push(`${tag}: aria-expanded not set on open`);
  if (!(await tab.evaluate(() => !!document.activeElement.closest('#zi-drawer')))) {
    problems.push(`${tag}: focus did not move into drawer`);
  }
  const slugs = await tab.$$eval('.zi-drawer-books [data-book]',
    (els) => els.map((el) => el.getAttribute('data-book')));
  if (slugs.length !== 5 || BOOK_SLUGS.some((slug) => !slugs.includes(slug))) {
    problems.push(`${tag}: drawer books ${JSON.stringify(slugs)}`);
  }
  // CONTRACTS-2: converted pages use .zi-booklinks ("This book" / "On this
  // page"); unconverted pages keep .zi-drawer-links. Home has no "This book".
  const linkCount = await tab.locator('.zi-booklinks a, .zi-drawer-links a').count();
  if (!linkCount) problems.push(`${tag}: drawer has no .zi-booklinks or .zi-drawer-links links`);
  await tab.keyboard.press('Escape');
  if (await drawer.isVisible()) problems.push(`${tag}: drawer did not close on Escape`);
  if ((await opener.getAttribute('aria-expanded')) !== 'false') problems.push(`${tag}: aria-expanded not cleared`);
  if (!(await tab.evaluate(() => document.activeElement === document.querySelector('[data-zi-drawer-open]')))) {
    problems.push(`${tag}: focus not returned to opener`);
  }
  await opener.click();
  if (width < 720) {
    // The phone sheet is full width, so no scrim is exposed: use the close button.
    await drawer.locator('[data-zi-drawer-close]').first().click();
  } else {
    await tab.mouse.click(width - 12, 300);
  }
  if (await drawer.isVisible()) problems.push(`${tag}: drawer did not close on phone close button / scrim`);
}

async function main() {
  if (!fs.existsSync(PUBLIC)) throw new Error('public/ does not exist; run make site first');
  const pw = path.join(SITE_TESTS, '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);

  const server = await makeServer(PORT);
  let browser;
  const problems = [];
  const seen = { new: 0, old: 0 };
  let checks = 0;
  let drawers = 0;
  try {
    browser = await chromium.launch({ headless: true });
    for (const [slug, page, expectedBook, fixture] of PAGES) {
      if (fixture && !fs.existsSync(path.join(ROOT, 'scripts', 'fixtures', page.slice('__fixtures/'.length)))) {
        throw new Error(`missing fixture ${page}`);
      }
      if (!fixture && !fs.existsSync(path.join(PUBLIC, page))) {
        throw new Error(`missing public/${page}`);
      }
      for (const width of WIDTHS) {
        for (const theme of THEMES) {
          const context = await browser.newContext({
            viewport: { width, height: 900 },
            colorScheme: theme,
            reducedMotion: 'reduce',
          });
          try {
            await initTheme(context, theme);
            const tab = await context.newPage();
            await tab.goto(`http://127.0.0.1:${PORT}${PREFIX}${page}`, { waitUntil: 'load', timeout: 60000 });
            const found = await tab.evaluate(inspect, { expectedBook, prefix: PREFIX });
            checks += 1;
            if (found.missing) {
              problems.push(`${slug}/${page} ${width} ${theme}: no top bar`);
              continue;
            }
            seen[found.kind] += 1;
            found.overflow.filter((o) => !o.ellipsized).forEach((o) => {
              problems.push(`${slug}/${page} ${width} ${theme}: overflow ${o.el} "${o.text}" ${o.scrollW}>${o.clientW}`);
            });
            found.overlaps.forEach((o) => {
              problems.push(`${slug}/${page} ${width} ${theme}: overlap ${o.a} / ${o.b} ${o.width}x${o.height}px`);
            });
            if (found.pageWidth.scroll > found.pageWidth.inner + 1) {
              problems.push(`${slug}/${page} ${width} ${theme}: sideways scroll ${found.pageWidth.scroll}>${found.pageWidth.inner}`);
            }
            // Every project's brand is a touch target on phones, old or new.
            if ((width === 360 || width === 390) && found.brand &&
                (found.brand.w < 43.5 || found.brand.h < 43.5)) {
              problems.push(`${slug}/${page} ${width} ${theme}: brand ${found.brand.w}x${found.brand.h}`);
            }
            if (found.kind === 'new') {
              if (!found.oneRow || found.barHeight > 70) {
                problems.push(`${slug}/${page} ${width} ${theme}: ${found.barHeight}px bar, oneRow=${found.oneRow}`);
              }
              if (!found.rootOk) problems.push(`${slug}/${page} ${width} ${theme}: 0i does not resolve to site root`);
              if (!found.bookOk) problems.push(`${slug}/${page} ${width} ${theme}: book link wrong or missing (expected ${expectedBook || 'none on home'})`);
              if (!found.hasDrawer) problems.push(`${slug}/${page} ${width} ${theme}: no #zi-drawer`);
              if ((width === 390 && theme === 'light') || (width === 1280 && theme === 'dark')) {
                drawers += 1;
                await checkDrawer(tab, `${slug}/${page} ${width} ${theme}`, problems, width);
              }
            }
          } finally {
            await context.close();
          }
        }
      }
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  console.log(`topbar: ${checks} page/width/theme checks (${seen.new} new, ${seen.old} legacy), ${drawers} drawer checks, ${problems.length} problem(s)`);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('topbar: one row, no overflow, overlap or sideways scroll, good brand and working drawer.');
}

main().catch((err) => {
  console.error(`topbar: ${err.message}`);
  process.exit(1);
});
