#!/usr/bin/env node
// NAV5 R4 gate: figures sit with the text, and labels stay readable.
//
// Usage: node scripts/figure-scale.mjs <refDir> <newDir>
//
// Serves each directory under /0i/ on its own loopback port, opens
// every chapter page in scripts/screens.list in Chromium at 1280x900, and
// checks each figure against the rule for its book:
//
//   * AI (unchanged in NAV5): the on-screen height of the first SVG <text> is
//     at least 0.95x the same text in the reference site.
//   * System Design, SQL and NoSQL, Behind the Login, URL to Pixels: every
//     figure's left and right edges are within 1px of the prose paragraph's
//     edges at 1280 (the 46rem text column), AND any SVG label renders at
//     >= 12px — or, where a label would fall below 12px, the figure offers an
//     Enlarge control that shows it full size. Figures with no SVG <text> have
//     no label to shrink. The old ">= 95% of the pre-NAV4 size" rule no longer
//     applies outside AI.
//
// For every book it also checks that a playable stage has no empty grid band
// taller than 24px above or below the drawing, and that 390px pages do not
// scroll sideways. A clear per-figure line is printed for every measurement.
//
// Three tabs are reused for the whole sweep, so the browser is not repeatedly
// creating contexts. Exits non-zero on any failure; both servers close on exit.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const LIST = path.join(ROOT, 'scripts', 'screens.list');
const PREFIX = '/0i/';
const PORTS = [Number(process.env.ZI_PORT || 8151), Number(process.env.ZI_PORT || 8151) + 1];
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
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.sql': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
};

// Only AI keeps the pre-NAV4 comparison. Every other book follows the NAV5
// text-column rule; the site home has no figures and is only overflow-checked.
const AI_BOOK = 'ai-engineering';
const HOME_SLUG = 'home';
const EDGE_TOLERANCE = 1;   // px, "equal to the prose edges (±1 px)"
const MIN_LABEL_PX = 12;    // px at 1280, per D4
const MAX_BAND = 24;        // px of empty stage space above/below the drawing

const args = process.argv.slice(2);
if (args.length !== 2) {
  console.error('usage: node scripts/figure-scale.mjs <refDir> <newDir>');
  process.exit(2);
}
const dirs = args.map((dir) => path.resolve(dir));
for (const dir of dirs) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`not a directory: ${dir}`);
}

function serve(dir, port) {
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
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

const entries = fs.readFileSync(LIST, 'utf8').split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => line.split(/\s+/))
  .map(([slug, page]) => ({ slug, page }));

async function measure(tab, dirIndex, page) {
  await tab.goto(`http://127.0.0.1:${PORTS[dirIndex]}${PREFIX}${page}`, { waitUntil: 'load', timeout: 60000 });
  await tab.evaluate(() => document.fonts.ready);
  return tab.evaluate(() => {
    // Prose reference: the widest ordinary paragraph in the main column.
    // Chapters, chips, nav and figures are excluded so the measured edges are
    // the text measure the figures must match.
    const main = document.querySelector('main.zi-main, main#main, main');
    let pLeft = null;
    let pRight = null;
    let pWidth = 0;
    if (main) {
      for (const p of main.querySelectorAll('p')) {
        if (p.closest('figure, .zi-stage, nav, aside, header, footer')) continue;
        const r = p.getBoundingClientRect();
        if (r.width > pWidth) { pWidth = r.width; pLeft = r.left; pRight = r.right; }
      }
    }

    const nodes = [...document.querySelectorAll('figure, .zi-stage:not(figure *)')];
    const figures = nodes.map((fig, i) => {
      const r = fig.getBoundingClientRect();
      const svg = fig.querySelector('svg.dg, svg');
      const texts = svg ? [...svg.querySelectorAll('text')] : [];
      let vbWidth = 0;
      try { vbWidth = svg.viewBox.baseVal.width; } catch (e) { /* no viewBox */ }
      const svgWidth = svg ? svg.getBoundingClientRect().width : 0;
      const scale = vbWidth > 0 && svgWidth > 0 ? svgWidth / vbWidth : null;
      let minLabelPx = null;
      for (const t of texts) {
        const fontSize = parseFloat(getComputedStyle(t).fontSize);
        if (!fontSize || !isFinite(fontSize)) continue;
        // SVG user units are scaled by the viewBox; measure what the reader sees.
        const px = scale === null ? fontSize : fontSize * scale;
        minLabelPx = minLabelPx === null ? px : Math.min(minLabelPx, px);
      }
      // Enlarge may be a button, a link, or a data-attribute hook; accept any
      // control on the figure (or in its frame) named "enlarge".
      const controls = [
        ...fig.querySelectorAll('button, a, [role="button"], [data-zi-enlarge], [class*="enlarge"]'),
      ];
      const enlarge = controls.some((el) => {
        const haystack = [
          el.textContent || '', el.getAttribute('aria-label') || '', el.getAttribute('title') || '',
          el.className || '', el.getAttribute('data-zi-enlarge') || '',
        ].join(' ');
        return /enlarge/i.test(haystack);
      });
      const first = texts[0];
      const rect = first && first.getBoundingClientRect();
      const stage = fig.classList.contains('zi-stage') ? fig : fig.querySelector('.zi-stage');
      return {
        id: fig.id || `fig${i + 1}`,
        visible: r.width > 0 && r.height > 0,
        left: r.left,
        right: r.right,
        textHeight: rect ? rect.height : 0,
        top: stage && svg ? svg.getBoundingClientRect().top - stage.getBoundingClientRect().top : null,
        bottom: stage && svg ? stage.getBoundingClientRect().bottom - svg.getBoundingClientRect().bottom : null,
        minLabelPx,
        enlarge,
      };
    });
    return {
      pLeft,
      pRight,
      figures,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

function fmt(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(1); }

async function main() {
  const pw = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules', '@playwright', 'test', 'index.mjs');
  const { chromium } = await import(pathToFileURL(pw).href);
  const servers = [await serve(dirs[0], PORTS[0]), await serve(dirs[1], PORTS[1])];
  const browser = await chromium.launch({ headless: true });
  const contexts = [
    await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }),
    await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }),
    await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }),
  ];
  const tabs = await Promise.all(contexts.map((context) => context.newPage()));
  const [refTab, newTab, phoneTab] = tabs;
  const failures = [];
  let aiRatios = 0;
  let columnFigures = 0;
  let bandChecks = 0;
  try {
    for (const { slug, page } of entries) {
      const after = await measure(newTab, 1, page);
      const tag = `${slug}/${page}`;

      if (slug === AI_BOOK) {
        // AI is unchanged: keep the old >= 0.95x comparison with the reference.
        const before = await measure(refTab, 0, page);
        if (before.figures.length !== after.figures.length) {
          failures.push(`${tag}: figure count ${before.figures.length} -> ${after.figures.length}`);
          continue;
        }
        after.figures.forEach((fig, i) => {
          if (fig.top !== null) bandChecks += 1;
          if (fig.top !== null && fig.top > MAX_BAND) {
            failures.push(`${tag} ${fig.id}: ${fmt(fig.top)}px empty band above the drawing`);
          }
          if (fig.bottom !== null && fig.bottom > MAX_BAND) {
            failures.push(`${tag} ${fig.id}: ${fmt(fig.bottom)}px empty band below the drawing`);
          }
          if (!fig.textHeight || !before.figures[i].textHeight) return; // no drawn text to measure
          aiRatios += 1;
          const ratio = fig.textHeight / before.figures[i].textHeight;
          const ok = ratio >= 0.95;
          console.log(`figure-scale: ${tag} ${fig.id} AI text ${fmt(fig.textHeight)}px / ref ${fmt(before.figures[i].textHeight)}px = ${(ratio * 100).toFixed(0)}% → ${ok ? 'PASS' : 'FAIL'}`);
          if (!ok) {
            failures.push(`${tag} ${fig.id}: text height ${fmt(fig.textHeight)}px vs ${fmt(before.figures[i].textHeight)}px in reference (${(ratio * 100).toFixed(0)}%)`);
          }
        });
      } else if (slug !== HOME_SLUG) {
        // NAV5 rule: figure edges match prose, and labels >= 12px or Enlarge.
        after.figures.forEach((fig) => {
          if (fig.top !== null) bandChecks += 1;
          if (fig.top !== null && fig.top > MAX_BAND) {
            failures.push(`${tag} ${fig.id}: ${fmt(fig.top)}px empty band above the drawing`);
          }
          if (fig.bottom !== null && fig.bottom > MAX_BAND) {
            failures.push(`${tag} ${fig.id}: ${fmt(fig.bottom)}px empty band below the drawing`);
          }
          if (!fig.visible) return; // hidden stage: nothing painted to align
          if (after.pLeft === null || after.pRight === null) {
            failures.push(`${tag} ${fig.id}: no prose paragraph to measure the text column against`);
            return;
          }
          columnFigures += 1;
          const dLeft = fig.left - after.pLeft;
          const dRight = fig.right - after.pRight;
          const edgesOk = Math.abs(dLeft) <= EDGE_TOLERANCE && Math.abs(dRight) <= EDGE_TOLERANCE;
          // A figure with no SVG <text> has no label that can render too small;
          // Enlarge is only required where a label would fall below 12px.
          const labelOk = fig.minLabelPx === null || fig.minLabelPx >= MIN_LABEL_PX || fig.enlarge;
          const ok = edgesOk && labelOk;
          console.log(`figure-scale: ${tag} ${fig.id} edges ${fmt(fig.left)}/${fmt(fig.right)} vs prose ${fmt(after.pLeft)}/${fmt(after.pRight)} (Δ ${fmt(dLeft)}/${fmt(dRight)}px); min label ${fig.minLabelPx === null ? 'none' : fmt(fig.minLabelPx) + 'px'}; Enlarge=${fig.enlarge ? 'yes' : 'no'} → ${ok ? 'PASS' : 'FAIL'}`);
          if (!edgesOk) {
            failures.push(`${tag} ${fig.id}: edges Δ ${fmt(dLeft)}/${fmt(dRight)}px from prose (need ±${EDGE_TOLERANCE}px)`);
          }
          if (!labelOk) {
            failures.push(`${tag} ${fig.id}: min SVG label ${fmt(fig.minLabelPx)}px and no Enlarge control (need ≥${MIN_LABEL_PX}px or Enlarge)`);
          }
        });
      }

      const phone = await measure(phoneTab, 1, page);
      if (phone.overflow > 1) {
        failures.push(`${tag}: 390px page scrolls sideways by ${phone.overflow}px`);
      }
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await browser.close();
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  }
  if (failures.length) {
    console.error(`figure-scale: ${failures.length} failure(s):\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`figure-scale: ${aiRatios} AI text ratios ≥0.95x reference; ${columnFigures} figures fit the text column (±${EDGE_TOLERANCE}px) with labels ≥${MIN_LABEL_PX}px or Enlarge; ${bandChecks} stage-band checks; no 390px overflow.`);
}

main().catch((err) => { console.error(`figure-scale: ${err.message}`); process.exit(1); });
