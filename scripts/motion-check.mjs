#!/usr/bin/env node
// UI2 motion proof: request/async dashes flow from page load when the reader
// allows motion, step reveals happen only after interaction, and nothing
// animates under prefers-reduced-motion: reduce or in print (CSS gate).
//
// Usage: node scripts/motion-check.mjs [dir]
//
// Serves a built site under /0i/, opens a System Design figure and a
// Behind the Login sequence figure twice — once with motion allowed and once
// with it requested — and reports the CSS animation on a sig/async edge before
// and after pressing Next. Exits non-zero if either mode breaks the rule.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const arg = process.argv[2];
const DIR = arg ? path.resolve(arg) : path.join(ROOT, 'public');
const PORT = Number(process.env.ZI_PORT || 8158);
const PREFIX = '/0i/';
const PAGES = [
  'system-design/journey-of-a-request.html',
  'authentication-and-security/sessions.html',
];
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.sql': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
};
if (!fs.existsSync(DIR) || !fs.statSync(DIR).isDirectory()) throw new Error(`not a directory: ${DIR}`);

function serve(dir) {
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
    catch { res.writeHead(400).end('bad request'); return; }
    if (!pathname.startsWith(PREFIX)) { res.writeHead(404).end('not found'); return; }
    let rel = pathname.slice(PREFIX.length);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(dir, rel);
    if (file !== dir && !file.startsWith(dir + path.sep)) { res.writeHead(403).end('forbidden'); return; }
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

// Animation state on the figure at a given moment. The dash edge is sampled
// on the authored .e.sig / .e.async class, not on interaction-only .zi-flow.
function inspect() {
  const fig = document.querySelector('figure[data-player]');
  if (!fig) return { missing: true };
  const dash = fig.querySelector('.e.sig, .e.async');
  const entered = fig.querySelector('.zi-enter');
  return {
    hasMotionClass: document.documentElement.classList.contains('zi-motion'),
    dashName: dash ? getComputedStyle(dash).animationName : 'no-edge',
    enterName: entered ? getComputedStyle(entered).animationName : 'none',
    running: fig.getAnimations({ subtree: true }).length,
  };
}

async function main() {
  const pw = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules', '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);
  const server = await serve(DIR);
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        reducedMotion,
        deviceScaleFactor: 1,
      });
      const tab = await context.newPage();
      for (const page of PAGES) {
        await tab.goto(`http://127.0.0.1:${PORT}${PREFIX}${page}`, { waitUntil: 'load', timeout: 60000 });
        await tab.evaluate(() => document.fonts.ready);
        const before = await tab.evaluate(inspect);
        if (before.missing) throw new Error(`${page}: no playable figure`);
        if (before.dashName === 'no-edge') throw new Error(`${page}: no sig/async edge to sample`);
        console.log(`${reducedMotion.padEnd(14)} ${path.basename(page)} load: zi-motion=${before.hasMotionClass} dash=${before.dashName} enter=${before.enterName} running=${before.running}`);

        if (reducedMotion === 'no-preference') {
          if (!before.hasMotionClass) failures.push(`${page}: .zi-motion missing with motion allowed`);
          if (!before.dashName.includes('zi-flow')) failures.push(`${page}: dashes are not flowing on load`);
          if (before.running === 0) failures.push(`${page}: no running animation on load`);
          if (before.enterName !== 'none' && before.enterName !== '') {
            failures.push(`${page}: step reveal animated on load (before interaction)`);
          }
        } else {
          if (before.hasMotionClass) failures.push(`${page}: .zi-motion present despite reduced motion`);
          if (before.dashName !== 'none' && before.dashName !== '') failures.push(`${page}: dash still animating with reduced motion`);
          if (before.running !== 0) failures.push(`${page}: ${before.running} animation(s) on load with reduced motion`);
        }

        const next = await tab.$('figure[data-player] button[aria-label="Next step"]');
        if (!next) throw new Error(`${page}: no Next step control`);
        await next.click();
        const after = await tab.evaluate(inspect);
        console.log(`${reducedMotion.padEnd(14)} ${path.basename(page)} next: zi-motion=${after.hasMotionClass} dash=${after.dashName} enter=${after.enterName} running=${after.running}`);
        if (reducedMotion === 'no-preference') {
          if (after.enterName === 'none' || !after.enterName.includes('zi-enter')) {
            failures.push(`${page}: no step-reveal animation after Next`);
          }
          if (after.running === 0) failures.push(`${page}: no running animations after Next`);
        } else {
          if (after.hasMotionClass) failures.push(`${page}: .zi-motion present despite reduced motion`);
          if (after.running !== 0) failures.push(`${page}: ${after.running} animation(s) running with reduced motion`);
          if (after.enterName !== 'none' && after.enterName !== '') {
            failures.push(`${page}: reveal animation still named with reduced motion`);
          }
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  if (failures.length) {
    console.error(`motion-check: ${failures.length} failure(s):\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log('motion-check: dashes flow on load, step reveals wait for interaction, and reduced motion animates nothing.');
}

main().catch((err) => { console.error(`motion-check: ${err.message}`); process.exit(1); });
