#!/usr/bin/env node
// Accessibility sweep: run axe-core over every page in scripts/screens.list,
// in both themes at 1280 and 390px, and fail on serious or critical violations.
//
// Usage: node scripts/a11y.mjs
//
// Serves public/ at http://127.0.0.1:8141/0i/ from this process, using
// the same Playwright 1.65.0 and axe-core 4.14.0 installs as the AI site tests.
// The server and browser are always closed on exit.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const LIST = path.join(ROOT, 'scripts', 'screens.list');
// Worktrees cut for a single agent may not have the site-tests install. Use
// the local copy when present, otherwise the NODE_PATH entry CONTRACTS §4 names.
const LOCAL_SITE_TESTS = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules');
const NODE_PATH_SITE_TESTS = (process.env.NODE_PATH || '').split(path.delimiter)
  .map((p) => p.trim()).filter(Boolean)
  .find((p) => fs.existsSync(path.join(p, '@playwright', 'test', 'index.mjs')));
const SITE_TESTS = fs.existsSync(path.join(LOCAL_SITE_TESTS, '@playwright', 'test', 'index.mjs'))
  ? LOCAL_SITE_TESTS : (NODE_PATH_SITE_TESTS || LOCAL_SITE_TESTS);
const PORT = Number(process.env.ZI_PORT || 8141);
const PREFIX = '/0i/';
const THEMES = ['light', 'dark'];
const WIDTHS = [1280, 390];
const BLOCKING = new Set(['serious', 'critical']);
const VERBOSE = process.argv.includes('--verbose');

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
  const missing = [];
  for (const [i, raw] of fs.readFileSync(LIST, 'utf8').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const fields = line.split(/\s+/);
    if (fields.length !== 2) throw new Error(`${LIST}:${i + 1}: expected "slug path.html", got "${line}"`);
    const [slug, page] = fields;
    if (!fs.existsSync(path.join(PUBLIC, page))) {
      // REVIEW-1 item 2: a stale list entry is a failure, but it must not stop
      // the other pages from being scanned. Report it now, fail at the end.
      console.error(`a11y: ${LIST}:${i + 1}: missing public/${page} — skipping ${slug}/${page}`);
      missing.push(`${LIST}:${i + 1}: missing public/${page} (${slug}/${page})`);
      continue;
    }
    entries.push({ slug, page });
  }
  if (!entries.length && !missing.length) throw new Error(`${LIST}: no pages listed`);
  return { entries, missing };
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
  const { entries, missing } = readList();
  const pw = path.join(SITE_TESTS, '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);
  const axe = path.join(SITE_TESTS, '@axe-core', 'playwright', 'dist', 'index.mjs');
  const { AxeBuilder } = await import(pathToFileURL(axe).href);

  const server = await makeServer();
  let browser;
  const blocking = [];
  let scans = 0;
  let minor = 0;
  const minorRules = new Set();
  try {
    browser = await chromium.launch({ headless: true });
    for (const { slug, page } of entries) {
      for (const width of WIDTHS) {
        for (const theme of THEMES) {
          const context = await browser.newContext({
            viewport: { width, height: width === 390 ? 844 : 900 },
            colorScheme: theme,
            reducedMotion: 'reduce',
          });
          try {
            await initTheme(context, theme);
            const tab = await context.newPage();
            tab.setDefaultTimeout(60000);
            await tab.goto(`http://127.0.0.1:${PORT}${PREFIX}${page}`, { waitUntil: 'load', timeout: 60000 });
            await tab.evaluate(() => document.fonts.ready);
            const results = await new AxeBuilder({ page: tab }).analyze();
            scans += 1;
            for (const violation of results.violations.filter((v) => !BLOCKING.has(v.impact))) {
              minor += 1;
              minorRules.add(`${violation.impact}:${violation.id}`);
            }
            for (const violation of results.violations.filter((v) => BLOCKING.has(v.impact))) {
              const targets = violation.nodes.slice(0, 3).map((n) => n.target.join(' '));
              blocking.push(`${slug}/${page} [${width}px ${theme}] ${violation.impact} ${violation.id}: ${violation.help} (${violation.nodes.length} node(s): ${targets.join(', ')})`);
              if (VERBOSE) {
                for (const node of violation.nodes.slice(0, 3)) {
                  blocking.push(`    target: ${node.target.join(' ')}\n    html: ${node.html.slice(0, 400)}\n    why: ${node.failureSummary?.replace(/\s+/g, ' ').slice(0, 400)}`);
                }
              }
            }
          } finally {
            await context.close();
          }
        }
      }
      console.log(`a11y: ${slug}/${page} done`);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  console.log(`\na11y: ${scans} page/width/theme scans, ${minor} moderate/minor violation(s), ${blocking.length} serious/critical violation(s)`);
  if (minorRules.size) console.log(`a11y: non-blocking rules: ${[...minorRules].sort().join(', ')}`);
  if (blocking.length) {
    console.error(blocking.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('a11y: no serious or critical violations.');
  }
  if (missing.length) {
    console.error(`a11y: ${missing.length} listed page(s) missing and skipped:`);
    console.error(missing.join('\n'));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`a11y: ${err.message}`);
  process.exit(1);
});
