#!/usr/bin/env node
// Baseline screenshots with Playwright 1.65.0 (from the AI site-tests install).
//
// Usage: node scripts/screens.mjs [outDir]
//        node scripts/screens.mjs --figures <outDir>
// Default outDir: .baseline/screens (resolved from the repository root).
//
// Serves public/ at http://127.0.0.1:8140/0i/ from this process, then
// screenshots every "slug page" line in scripts/screens.list at 1280x900 and
// 390x844, in light and dark, in Chromium. The server is always closed on exit.
//
// With --figures, only 1280-wide screenshots are made: the first two playable
// figures on each listed page are captured as element screenshots, both at the
// start and after clicking "Next step" twice (light and dark).
//
// Theme is forced three ways so every project honours it: localStorage
// 'book-theme' for the Node books, the 'theme' field of 'aieb:v1' for AI
// Engineering, and html[data-theme] (also mirrored with colorScheme).

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const LIST = path.join(ROOT, 'scripts', 'screens.list');
const PORT = Number(process.env.ZI_PORT || 8140);
const PREFIX = '/0i/';
const SIZES = [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
];
const THEMES = ['light', 'dark'];
const FIGURES_MODE = process.argv[2] === '--figures';
const arg = FIGURES_MODE ? process.argv[3] : process.argv[2];
if (FIGURES_MODE && !arg) throw new Error('usage: node scripts/screens.mjs --figures <outDir>');
const OUT = arg ? path.resolve(process.cwd(), arg) : path.join(ROOT, '.baseline', 'screens');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.sql': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
};

function readList() {
  const entries = [];
  const text = fs.readFileSync(LIST, 'utf8');
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const fields = line.split(/\s+/);
    if (fields.length !== 2) throw new Error(`${LIST}:${i + 1}: expected "slug path.html", got "${line}"`);
    const [slug, page] = fields;
    if (!fs.existsSync(path.join(PUBLIC, page))) throw new Error(`${LIST}:${i + 1}: missing public/${page}`);
    if (entries.some((e) => e.slug === slug && e.page === page)) throw new Error(`${LIST}:${i + 1}: duplicate entry`);
    entries.push({ slug, page });
  });
  if (!entries.length) throw new Error(`${LIST}: no pages listed`);
  return entries;
}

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

async function main() {
  if (!fs.existsSync(PUBLIC)) throw new Error('public/ does not exist; run make site first');
  const entries = readList();
  const pw = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules', '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const server = await makeServer();
  let browser;
  let taken = 0;
  try {
    browser = await chromium.launch({ headless: true });
    for (const { slug, page } of entries) {
      const pageSlug = page.replace(/\//g, '-');
      for (const theme of THEMES) {
        const sizes = FIGURES_MODE ? [SIZES[0]] : SIZES;
        for (const { width, height } of sizes) {
          const context = await browser.newContext({
            viewport: { width, height },
            colorScheme: theme,
            deviceScaleFactor: 1,
            // E1: screenshots must be deterministic, so figure motion is off.
            reducedMotion: 'reduce',
          });
          try {
            await initTheme(context, theme);
            const tab = await context.newPage();
            await tab.goto(`http://127.0.0.1:${PORT}${PREFIX}${page}`, { waitUntil: 'load', timeout: 60000 });
            await tab.evaluate(() => document.fonts.ready);
            if (FIGURES_MODE) {
              const figures = await tab.$$('figure[data-player]');
              for (let i = 0; i < Math.min(2, figures.length); i += 1) {
                const base = `${slug}__${pageSlug}__fig${i + 1}__${width}__${theme}`;
                await figures[i].screenshot({ path: path.join(OUT, `${base}__start.png`) });
                taken += 1;
                const next = await figures[i].$('button[aria-label="Next step"]');
                if (!next) throw new Error(`${slug}/${page}: playable figure ${i + 1} has no Next step control`);
                await next.click();
                await next.click();
                // Let the pre-existing opacity transition settle so the
                // element screenshot is a stable frame, not a mid-transition
                // one. Motion is off (reducedMotion) in every context anyway.
                await tab.waitForTimeout(450);
                await figures[i].screenshot({ path: path.join(OUT, `${base}__step2.png`) });
                taken += 1;
              }
            } else {
              const name = `${slug}__${pageSlug}__${width}__${theme}.png`;
              await tab.screenshot({ path: path.join(OUT, name) });
              taken += 1;
            }
          } finally {
            await context.close();
          }
        }
      }
      console.log(`screens: ${slug}/${page} done`);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  if (FIGURES_MODE) console.log(`screens: ${taken} figure screenshots -> ${OUT}`);
  else console.log(`screens: ${taken} screenshots (${entries.length} pages x 2 widths x 2 themes) -> ${OUT}`);
}

main().catch((err) => {
  console.error(`screens: ${err.message}`);
  process.exit(1);
});
