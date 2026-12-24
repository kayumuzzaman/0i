#!/usr/bin/env node
// Check the built site in public/: every relative link must resolve, every local
// fragment must exist, and every github.io link must point under /0i/.
// No dependencies; run from anywhere with `node scripts/check-site.mjs`.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'site.config.json'), 'utf8'));
const BASE = new URL(CONFIG.baseUrl);
const EXPECTED_PREFIX = `${BASE.pathname.replace(/\/+$/, '')}/`;

const errors = [];
const fail = (file, message) => errors.push(`${relative(file)}: ${message}`);
const relative = (file) => path.relative(ROOT, file);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else if (entry.isFile()) out.push(p);
  }
  return out;
}

// HTML comments (the book's sync markers) are not real links.
function withoutComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

const TAG_RE = /<([a-z][\w-]*)\b[^>]*>/gi;
const HREF_RE = /\bhref="([^"]*)"/i;
const SRC_RE = /\bsrc="([^"]*)"/i;
const RESOURCE_TAGS = new Set(['script', 'img', 'iframe', 'link', 'source', 'video', 'audio', 'embed', 'object', 'track']);
const ID_RE = /\bid="([^"]*)"/g;

function idsIn(file) {
  if (!file.endsWith('.html') || !fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8');
  return new Set([...html.matchAll(ID_RE)].map((m) => m[1]));
}

function checkHtml(file) {
  const html = withoutComments(fs.readFileSync(file, 'utf8'));
  const urls = [];
  for (const tag of html.matchAll(TAG_RE)) {
    const name = tag[1].toLowerCase();
    const href = HREF_RE.exec(tag[0]);
    if (href) urls.push({ attr: 'href', url: href[1] });
    // src on <pre> is the book's source-file metadata, not a loaded resource.
    if (RESOURCE_TAGS.has(name)) {
      const src = SRC_RE.exec(tag[0]);
      if (src) urls.push({ attr: 'src', url: src[1] });
    }
  }
  for (const { attr, url: raw } of urls) {
    const url = raw.trim();
    if (!url || /^(?:[a-z][a-z0-9+.-]*:|\/\/|data:|mailto:|javascript:|about:)/i.test(url)) continue;
    if (url.startsWith('/')) {
      // 404.html is served by GitHub Pages at any URL depth, so its links are
      // deliberately root-absolute (NAV3 S8). Resolve them against public/
      // here instead of rejecting them; every other page stays relative.
      if (path.basename(file) !== '404.html') {
        fail(file, `root-absolute URL ${url} (this site needs relative links)`);
        continue;
      }
      // They must sit under the site's base path (/0i/ on GitHub
      // Pages), or they would point outside the site.
      if (!url.startsWith(BASE.pathname)) {
        fail(file, `root-absolute ${url} outside ${BASE.pathname}`);
        continue;
      }
      const [rawTarget, fragment] = url.split('#', 2);
      const target = path.join(PUBLIC, rawTarget.slice(BASE.pathname.length));
      if (!fs.existsSync(target)) {
        fail(file, `broken root-absolute ${url} (missing ${relative(target)})`);
        continue;
      }
      if (fragment && target.endsWith('.html')) {
        const ids = idsIn(target);
        if (ids && !ids.has(fragment) && !ids.has(decodeURIComponent(fragment))) {
          fail(file, `broken fragment ${url} (#${fragment} not found in ${relative(target)})`);
        }
      }
      continue;
    }
    const [rawTarget, fragment] = url.split('#', 2);
    const target = (rawTarget || '').split('?')[0];
    let targetFile = file;
    if (target) {
      const resolved = path.resolve(path.dirname(file), target);
      const ok = fs.existsSync(resolved) || fs.existsSync(`${resolved}.html`) ||
        (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() && fs.existsSync(path.join(resolved, 'index.html')));
      if (!ok) {
        fail(file, `broken ${attr} ${url} (missing ${relative(resolved)})`);
        continue;
      }
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) targetFile = path.join(resolved, 'index.html');
      else if (fs.existsSync(resolved)) targetFile = resolved;
      else targetFile = `${resolved}.html`;
    }
    if (fragment && targetFile.endsWith('.html')) {
      const ids = idsIn(targetFile);
      if (ids && !ids.has(fragment) && !ids.has(decodeURIComponent(fragment))) {
        fail(file, `broken fragment ${url} (#${fragment} not found in ${relative(targetFile)})`);
      }
    }
  }
}

function checkAbsoluteLinks(file) {
  const text = fs.readFileSync(file, 'utf8');
  const re = /https?:\/\/[^\s"'<>)]*kayumuzzaman\.github\.io[^\s"'<>)]*/gi;
  for (const match of text.matchAll(re)) {
    try {
      const u = new URL(match[0].replace(/[.,;]+$/, ''));
      if (!u.pathname.startsWith(EXPECTED_PREFIX) && u.pathname !== BASE.pathname.replace(/\/+$/, '')) {
        fail(file, `github.io link outside ${BASE.pathname}: ${match[0]}`);
      }
    } catch {
      fail(file, `unparseable github.io link: ${match[0]}`);
    }
  }
}

// The drawer's book rows carry fixed counts (see DRAWER_BOOKS in
// packages/book-kit/build.mjs and the static AI Engineering and URL to Pixels
// pages), while the home cards count from each book's own source. When a book
// grows, the fixed copies go stale, as System Design's did at 102 instead of
// 108. Every drawer row must therefore match the count on the home card.
const CARD_RE = /<a class="home-book" data-book="([^"]+)"[\s\S]*?<span class="zi-chip is-book home-book-count">([^<]*)<\/span>/g;
const DRAWER_ROW_RE = /data-book="([^"]+)"[^>]*>\s*<span class="zi-mark"[^>]*>0i<\/span><span><b>[^<]*<\/b><small>([^<]*)<\/small>/g;

function cardCounts() {
  const home = path.join(PUBLIC, 'index.html');
  if (!fs.existsSync(home)) return null;
  const counts = new Map();
  for (const m of fs.readFileSync(home, 'utf8').matchAll(CARD_RE)) counts.set(m[1], m[2].trim());
  return counts.size ? counts : null;
}

function checkDrawerCounts(file, expected) {
  const html = withoutComments(fs.readFileSync(file, 'utf8'));
  for (const [, book, shown] of html.matchAll(DRAWER_ROW_RE)) {
    const want = expected.get(book);
    if (want && shown.trim() !== want) {
      fail(file, `drawer shows "${shown.trim()}" for ${book}, but its home card counts "${want}"`);
    }
  }
}

if (!fs.existsSync(PUBLIC)) {
  console.error('public/ does not exist; run scripts/build-site.mjs first');
  process.exit(1);
}

const files = walk(PUBLIC);
const expectedCounts = cardCounts();
if (!expectedCounts) fail(path.join(PUBLIC, 'index.html'), 'no home-book cards found to check drawer counts against');
// Page structure. A browser repairs a page with a missing or misplaced tag without a word, so
// a chapter once lost its links to the next one and nobody noticed. Say it here instead.
function checkStructure(file) {
  const html = withoutComments(fs.readFileSync(file, 'utf8')).replace(/<script\b[\s\S]*?<\/script>/g, '');
  const where = path.relative(PUBLIC, file);
  if (/http-equiv="refresh"/.test(html)) return;
  const count = (re) => (html.match(re) || []).length;
  if (count(/<main\b/g) !== 1 || count(/<\/main>/g) !== 1) errors.push(`${where}: needs exactly one <main> and one </main>`);
  if (html.slice(html.lastIndexOf('</html>') + 7).trim() || count(/<\/html>/g) !== 1) errors.push(`${where}: something follows </html>, or it is missing`);
  const ids = [...html.replace(/<template\b[\s\S]*?<\/template>/g, '').matchAll(/<[^>]*?\sid="([^"]+)"/g)].map((m) => m[1]);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (twice.length) errors.push(`${where}: id used twice: ${[...new Set(twice)].slice(0, 5).join(', ')}`);
  for (const tag of ['header', 'section', 'article', 'figure', 'nav', 'footer', 'aside', 'details', 'table']) {
    const open = count(new RegExp(`<${tag}\\b`, 'g')); const closed = count(new RegExp(`</${tag}>`, 'g'));
    if (open !== closed) errors.push(`${where}: ${open} <${tag}> and ${closed} </${tag}>`);
  }
  if (/ai-engineering\/chapters\//.test(where) && !/class="zi-lede"/.test(html)) errors.push(`${where}: no opening summary, so the contents page has none either`);
  if (/ai-engineering\/chapters\/|labs\/.+\/.+\.html$/.test(where) && !/class="zi-pager/.test(html)) errors.push(`${where}: no previous and next links`);
}

for (const file of files) {
  if (file.endsWith('.html')) checkStructure(file);
  if (file.endsWith('.html')) {
    checkHtml(file);
    if (expectedCounts) checkDrawerCounts(file, expectedCounts);
  }
  if (/\.(?:html|js|css|xml|txt|json)$/.test(file)) checkAbsoluteLinks(file);
}

if (errors.length) {
  console.error(`check-site: ${errors.length} problem(s):`);
  for (const e of errors.slice(0, 100)) console.error(`  - ${e}`);
  if (errors.length > 100) console.error(`  ... and ${errors.length - 100} more`);
  process.exit(1);
}
console.log(`check-site: ${files.length} files checked, no broken links or stale URLs`);
