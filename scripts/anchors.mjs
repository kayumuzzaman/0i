#!/usr/bin/env node
// V2-F1 gate: in-page #links must land below every sticky/fixed header.
//
// Usage: node scripts/anchors.mjs
//
// Serves public/ at http://127.0.0.1:8151/0i/ from this process and
// closes both the server and the browser on exit. Playwright 1.65.0 is imported
// from the AI site tests' install; no new dependency is added.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
// Worktrees cut for a single agent may not have the site-tests install. Use
// the local copy when present, otherwise the NODE_PATH entry CONTRACTS §4 names.
const LOCAL_SITE_TESTS = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules');
const NODE_PATH_SITE_TESTS = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((p) => p.trim()).filter(Boolean)
  .find((p) => fs.existsSync(path.join(p, '@playwright', 'test', 'index.mjs')));
const SITE_TESTS = fs.existsSync(path.join(LOCAL_SITE_TESTS, '@playwright', 'test', 'index.mjs'))
  ? LOCAL_SITE_TESTS : (NODE_PATH_SITE_TESTS || LOCAL_SITE_TESTS);
const PORT = Number(process.env.ZI_PORT || 8151);
const PREFIX = '/0i/';
const WIDTHS = [390, 1280];
const THEMES = ['light', 'dark'];
const MAX_LINKS = 30;
const PAGES = [
  'ai-engineering/chapters/07-calling-models.html',
  'ai-engineering/chapters/05-sampling-and-the-context-window.html',
  'ai-engineering/index.html',
  'ai-engineering/parts/04-retrieval.html',
  'system-design/journey-of-a-request.html',
  'authentication-and-security/sessions.html',
  'sql-and-nosql/joins.html',
  'index.html',
  'url-to-pixels/index.html',
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
  '.wasm': 'application/wasm',
};

function makeServer() {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }
    if (!pathname.startsWith(PREFIX)) {
      res.writeHead(404).end('not found');
      return;
    }
    let rel = pathname.slice(PREFIX.length);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(PUBLIC, rel);
    if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end('not found');
        return;
      }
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

function collectLinks() {
  // Only test links the reader can actually follow. B-HOME hides the drawer's
  // "Pick up where you left off" item when there is no saved place (REVIEW-1
  // item 2), so its #continue link has no rendered box and must be skipped.
  return Array.from(document.querySelectorAll('a[href^="#"]'))
    .filter((a) => !a.closest('[hidden]') && a.getClientRects().length > 0)
    .map((a) => a.getAttribute('href'))
    // #top deliberately targets the sticky bar at y=0 (NAV3 S6 back-to-top);
    // it cannot and need not clear that same bar.
    .filter((h) => h.length > 1 && h !== '#top' && document.getElementById(h.slice(1)))
    .slice(0, 30);
}

function measure(hash) {
  const el = document.getElementById(hash.slice(1));
  const sticky = Array.from(document.querySelectorAll('body *')).filter((e) => {
    const c = getComputedStyle(e);
    if (c.position !== 'sticky' && c.position !== 'fixed') return false;
    // Shell v3 has no left panel: the menu is a fixed drawer and the only
    // navigation. Neither the retired .sidebar/.zi-side nor the drawer is the
    // header — counting them reports an ~824px "header" and flags ordinary
    // in-page links as hidden. Only the site bar may cover an anchor.
    if (e.closest('.sidebar, .zi-side, #zi-drawer')) return false;
    const r = e.getBoundingClientRect();
    return r.top <= 2 && r.height > 10 && r.width > 100 &&
      r.left >= -1 && r.right <= innerWidth + 1 &&
      c.visibility !== 'hidden' && parseFloat(c.opacity) > 0.5;
  });
  return {
    id: hash,
    targetTop: Math.round(el.getBoundingClientRect().top),
    headerBottom: sticky.length
      ? Math.round(Math.max(...sticky.map((e) => e.getBoundingClientRect().bottom))) : 0,
  };
}

async function main() {
  if (!fs.existsSync(PUBLIC)) throw new Error('public/ does not exist; run make site first');
  const pw = path.join(SITE_TESTS, '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);

  const server = await makeServer();
  let browser;
  const hidden = [];
  let tested = 0;
  try {
    browser = await chromium.launch({ headless: true });
    for (const page of PAGES) {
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
            await tab.addInitScript(() => {
              document.documentElement.style.scrollBehavior = 'auto';
            });
            const links = await tab.evaluate(collectLinks);
            for (const hash of links) {
              await tab.evaluate((h) => {
                location.hash = '';
                location.hash = h;
                document.documentElement.style.scrollBehavior = 'auto';
              }, hash);
              await tab.waitForTimeout(30);
              const m = await tab.evaluate(measure, hash);
              tested += 1;
              const covered = m.headerBottom - m.targetTop;
              if (covered > 4) hidden.push({ page, width, theme, href: hash, covered });
            }
            console.log(`anchors: ${page} ${width} ${theme}: ${links.length} links tested`);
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
  console.log(`anchors: ${tested} in-page links, ${hidden.length} hidden`);
  if (hidden.length) {
    console.error(hidden.slice(0, 40).map((h) =>
      `${h.page} ${h.width} ${h.theme} ${h.href}: covered by ${h.covered}px`).join('\n'));
    process.exit(1);
  }
  console.log('anchors: every target clears the sticky header at 390 and 1280.');
}

main().catch((err) => {
  console.error(`anchors: ${err.message}`);
  process.exit(1);
});
