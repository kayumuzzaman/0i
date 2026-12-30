/*
 * NAV3 search index builder (production port of N-SEARCH/build-index.mjs).
 *
 * Reads the already-built site read-only from ZI_PUBLIC (default: <repo>/public)
 * and writes the compact five-book index into public/search-index/. It never
 * edits a built page; scripts/build-site.mjs calls it after every project is
 * built. Output is deterministic: the same input produces byte-identical files.
 *
 * Files written (each JSON also has a script-loadable .js twin for file://):
 *   catalog.json  books.json  <book>.json  <book>-steps.json
 *   catalog.js    books.js    <book>.js    <book>-steps.js
 *
 * Output records follow the contract:
 *   { book, kind, title, crumb, url, snippet, step?, of?, tag?, oldTitle? }
 * All `url` values are relative to the SITE ROOT (e.g.
 * "system-design/what-is-system-design.html#two-levels", or a step deep link
 * "system-design/caching.html?step=3#fig-lru"). Every file part and every
 * #fragment is checked to exist under ZI_PUBLIC.
 *
 * Run:  node scripts/build-search-index.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readLabs } from './labs.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.resolve(process.env.ZI_PUBLIC || path.join(ROOT, 'public'));
const OUT = path.join(PUBLIC, 'search-index');
fs.mkdirSync(OUT, { recursive: true });

/* ---------------------------------------------------------------- helpers */

const read = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(PUBLIC, rel));

function loadGlobal(rel, name) {
  const src = read(rel);
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: rel });
  return sandbox.window[name] !== undefined ? sandbox.window[name] : sandbox[name];
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', bull: '·', middot: '·', copy: '©',
};
function decode(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, k) => ENTITIES[k.toLowerCase()] ?? m);
}
function text(html) {
  return decode(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function snippet(raw, max = 240) {
  const s = text(raw);
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd() + '…';
}
function uniqueBy(records) {
  const seen = new Set();
  return records.filter((r) => {
    const key = `${r.book}|${r.kind}|${r.title}|${r.url}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// Snippets often begin with the page's own chapter/part header
// ("Chapter 12 · Part IV · Retrieval Turn text into a vector…"). Drop those
// leading segments when they repeat the crumb, so the snippet starts at the
// real content (review S5).
function stripCrumbFromSnippet(raw, crumb) {
  let s = String(raw || '').trim();
  const normNum = (x) => x.replace(/\b0+(\d+)/g, '$1');
  const rawParts = String(crumb || '').split('·').map((x) => x.trim()).filter(Boolean);
  const parts = rawParts.map((x) => normNum(x.toLowerCase()));
  for (let guard = 0; guard < 5; guard += 1) {
    const i = s.indexOf('·');
    if (i < 0) break;
    const head = s.slice(0, i).trim();
    const h = normNum(head.toLowerCase());
    const repeatsCrumb = parts.some((p) => p === h || (h.length <= 14 && p.startsWith(h)));
    if (!repeatsCrumb) break;
    s = s.slice(i + 1).trim();
  }
  // Some authored text ends a part header with a space instead of a separator
  // ("Part IV · Retrieval Turn text into a vector…"). Drop that leading label too.
  // The header may use spaces instead of separators ("Chapter 29 Part VIII ·
  // Production …"); peel those labels off repeatedly.
  for (let guard = 0; guard < 4; guard += 1) {
    const lower = normNum(s.toLowerCase());
    let stripped = false;
    for (let k = 0; k < parts.length; k += 1) {
      const p = parts[k];
      if (p.length < 3 || p.length > 80 || !lower.startsWith(p)) continue;
      const after = lower.slice(p.length);
      const sep = after.startsWith(' ·') ? 2 : after.startsWith(' ') ? 1 : 0;
      if (!sep) continue;
      s = s.slice(rawParts[k].length + sep).trim();
      stripped = true;
      break;
    }
    if (!stripped) break;
  }
  return s;
}
function rec(book, kind, title, crumb, url, snip, extra = {}) {
  const cleanCrumb = text(crumb);
  const cleanTitle = text(title);
  let cleanSnip = stripCrumbFromSnippet(snip, cleanCrumb);
  // A part row's own text opens with its title ("Part 0 · Orientation …"),
  // which is a label too, even though it is not in the crumb.
  if (kind === 'part') {
    // "Part IX · The capstone A cumulative build…" — strip the whole header.
    cleanSnip = cleanSnip.replace(/^Part\s+[IVX0-9]+\s*·\s*[^·]{2,60}?\s/, '').trim();
    const esc = cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const label = new RegExp(`^(?:Part\\s+[IVX0-9]+\\s*·\\s*)?${esc}(?:\\s*·\\s*|\\s+)`);
    cleanSnip = cleanSnip.replace(label, '').trim();
  }
  const r = {
    book, kind, title: cleanTitle, crumb: cleanCrumb,
    url, snippet: snippet(cleanSnip),
  };
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null && v !== '') r[k] = v;
  return r;
}

/* ------------------------------------------------------------ book catalog */

// Shelf counts come from the same built sources the home shelf uses: the AI
// chapters folder + book.json projects, each Node book's own search-index chapter
// records, and URL to Pixels' stage sections. Nothing is invented here.
function shelfCount(id) {
  if (id === 'ai-engineering') {
    const chapters = fs.readdirSync(path.join(PUBLIC, 'ai-engineering', 'chapters'))
      .filter((f) => f.endsWith('.html')).length;
    const data = JSON.parse(read('ai-engineering/data/book.json'));
    return `${chapters} chapters · ${(data.projects || []).length} projects`;
  }
  if (id === 'url-to-pixels') {
    const html = read('url-to-pixels/index.html');
    return `${(html.match(/<section class="stage"/g) || []).length} stages`;
  }
  const chapters = loadGlobal(`${id}/assets/search-index.js`, 'BOOK_INDEX')
    .filter((e) => e.k === 'c').length;
  return `${chapters} chapters`;
}

// D5: search uses short names everywhere; a full title lives only on its own
// book home page and as the shelf-card subtitle (built by build-site.mjs).
const BOOKS = [
  { id: 'ai-engineering', name: 'AI Engineering', short: 'AI Engineering', home: 'ai-engineering/index.html', shelfCount: shelfCount('ai-engineering') },
  { id: 'system-design', name: 'System Design', short: 'System Design', home: 'system-design/index.html', shelfCount: shelfCount('system-design') },
  { id: 'sql-and-nosql', name: 'SQL and NoSQL', short: 'SQL and NoSQL', home: 'sql-and-nosql/index.html', shelfCount: shelfCount('sql-and-nosql') },
  { id: 'authentication-and-security', name: 'Behind the Login', short: 'Behind the Login', home: 'authentication-and-security/index.html', shelfCount: shelfCount('authentication-and-security') },
  { id: 'url-to-pixels', name: 'URL to Pixels', short: 'URL to Pixels', home: 'url-to-pixels/index.html', shelfCount: shelfCount('url-to-pixels') },
];
const byId = Object.fromEntries(BOOKS.map((b) => [b.id, b]));
const siteUrl = (book, u) => `${book}/${u}`;

// R3/R6/R7 (D6): these pages are gone. A stale source record must never become
// a search result that points at a removed page, even mid-merge. The old AI
// search-data.js entries are still filtered here until their owner's branch
// lands; the full titles remain on the books' own home pages and shelf cards.
const REMOVED_PAGES = new Set([
  'ai-engineering/paths.html',
  'ai-engineering/search.html',
  'search.html',
]);
function dropRemoved(records) {
  return records.filter((r) => !REMOVED_PAGES.has(r.url.split('#')[0].split('?')[0]));
}

// Improvement 15 (A3·10): named tools are discoverable by name. Aliases are
// derived only from text already present in the built pages; no new prose is
// invented. They are attached to navigable records (not every step), and the
// palette scores them just below a title word match.
const TOOL_NAMES = [
  'Kafka', 'Redis', 'PostgreSQL', 'MongoDB', 'DynamoDB', 'JWT', 'OAuth',
  'OIDC', 'RAG', 'Consensus', 'Raft', 'gRPC', 'GraphQL', 'Kubernetes',
  'Docker', 'Prometheus', 'Elasticsearch', 'SQLite', 'MySQL', 'S3', 'SQS',
  'CDN', 'DNS', 'TLS',
];
function addAliases(records) {
  const byFile = new Map();
  for (const r of records) {
    if (!['chapter', 'section', 'part', 'lab'].includes(r.kind)) continue;
    const file = r.url.split('#')[0].split('?')[0];
    if (!byFile.has(file)) {
      let html = '';
      try { html = fs.readFileSync(path.join(PUBLIC, file), 'utf8'); } catch (e) { /* index check reports it */ }
      const weights = {};
      for (const tool of TOOL_NAMES) {
        const hits = html.match(new RegExp(`\\b${tool}\\b`, 'gi'));
        if (hits && hits.length >= 3) weights[tool.toLowerCase()] = hits.length;
      }
      byFile.set(file, weights);
    }
    const weights = byFile.get(file);
    const aliases = Object.keys(weights);
    if (aliases.length) { r.aliases = aliases; r.aliasWeight = weights; }
  }
  return records;
}

// In All-books scope every crumb must start with the book's short name, even
// where the authored source used a longer name or only a part label (review 5).
const CRUMB_ALIASES = {
  'ai-engineering': ['From Zero to AI Engineer', 'AI Engineering'],
  'system-design': ['The System Design Fieldbook', 'System Design Fieldbook'],
  'sql-and-nosql': ['SQL and NoSQL'],
  'authentication-and-security': ['Behind the Login'],
  'url-to-pixels': ['What Happens When', 'URL to Pixels'],
};
function finalCrumbs(records) {
  for (const r of records) {
    const short = byId[r.book]?.short || r.book;
    if (r.kind === 'book') { r.crumb = `${short} · the shelf`; continue; }
    const labels = [short, ...(CRUMB_ALIASES[r.book] || [])];
    let matched = false;
    for (const label of labels) {
      if (r.crumb === label) { r.crumb = short; matched = true; break; }
      if (r.crumb.startsWith(`${label} · `)) {
        r.crumb = `${short} · ${r.crumb.slice(label.length + 3)}`; matched = true; break;
      }
      if (r.crumb.startsWith(`${label} `)) {
        r.crumb = `${short} · ${r.crumb.slice(label.length + 1)}`; matched = true; break;
      }
    }
    if (!matched) r.crumb = `${short} · ${r.crumb}`;
  }
  return records;
}

/* -------------------------------------------------------------- part maps */

function nodeParts(book) {
  const html = read(`${book}/index.html`);
  const re = /<section class="part zi-panel" id="part-([a-z0-9-]+)">\s*<div class="part-head"><h2><span class="part-no zi-chip is-book">([^<]+)<\/span>([^<]+)<\/h2>([\s\S]*?)<\/section>/g;
  const map = {};
  let m;
  while ((m = re.exec(html))) {
    const blurb = text((m[4].match(/<p class="blurb">([\s\S]*?)<\/p>/) || [])[1] || '');
    map[m[1]] = { label: `${m[2].trim()} · ${text(m[3])}`, blurb };
  }
  return map;
}

function aiParts() {
  const html = read('ai-engineering/index.html');
  const labelByPath = {}, labelByChapter = {};
  let m;
  // Pre-R2 AI home: part-card articles with a part-chapters list.
  const re = /<article class="part-card" data-part="(p\d+)">\s*<p class="part-num">([^<]+)<\/p>\s*<h3><a href="([^"]+)">([^<]+)<\/a><\/h3>\s*<ol class="part-chapters">([\s\S]*?)<\/ol>/g;
  let legacy = 0;
  while ((m = re.exec(html))) {
    legacy += 1;
    const label = `${m[2].trim()} · ${text(m[4])}`;
    labelByPath[m[3]] = label;
    for (const cm of m[5].matchAll(/href="(chapters\/[^"]+)">(\d+)\s*·/g)) {
      labelByChapter[cm[1]] = label;
    }
  }
  // R2 moves the AI home into the shared (Node) home format: part sections
  // carry a part-no chip and an <ol class="chapters"> of chapter rows. Read
  // that too, so chapter crumbs keep their part label after the rewrite.
  if (!legacy) {
    const secRe = /<section class="part zi-panel" id="part-([\w-]+)">([\s\S]*?)<\/section>/g;
    while ((m = secRe.exec(html))) {
      const head = (m[2].match(/<h2>([\s\S]*?)<\/h2>/) || [])[1] || '';
      const num = text((head.match(/<span class="part-no[^"]*">([^<]+)<\/span>/) || [])[1] || '').trim();
      const title = text(head.replace(/<span class="part-no[^"]*">[^<]*<\/span>/, '')).trim();
      const label = [num, title].filter(Boolean).join(' · ');
      if (!label) continue;
      labelByPath[`index.html#part-${m[1]}`] = label;
      const list = (m[2].match(/<ol class="chapters">([\s\S]*?)<\/ol>/) || [])[1] || '';
      for (const cm of list.matchAll(/href="([^"]*chapters\/[^"]+\.html)"/g)) {
        labelByChapter[cm[1]] = label;
      }
    }
  }
  return { labelByPath, labelByChapter };
}

/* --------------------------------------------------------------- builders */

function buildBooks() {
  return BOOKS.map((b) =>
    rec(b.id, 'book', b.name, 'Zero Index · the shelf', b.home, b.shelfCount, { tag: b.shelfCount })
  );
}

// The indexed text of an AI page opens with the small labels above its title
// (breadcrumb, "Chapter 6 of 43", "Part II · Working with models"). The crumb
// already says that, so take them off, reading the labels from the page itself.
const PAGE_LABEL = /<p class="(?:zi-crumbs|zi-chapter-pos|chapter-meta|eyebrow|tag-row)"[^>]*>([\s\S]*?)<\/p>/g;
function withoutPageLabels(page, raw) {
  const squash = (t) => t.replace(/\s+/g, '');
  let s = text(raw);
  for (const [, label] of read(`ai-engineering/${page}`).matchAll(PAGE_LABEL)) {
    // Compare without spaces: the two sources put them in different places.
    const want = squash(text(label));
    let end = 0;
    for (let got = ''; end < s.length && got.length < want.length; end += 1) got += squash(s[end]);
    if (want && squash(s.slice(0, end)) === want) s = s.slice(end).trim();
  }
  return s;
}

function buildAI() {
  const data = loadGlobal('ai-engineering/assets/data/search-data.js', 'SEARCH_DATA');
  const parts = aiParts();
  const out = [];

  for (const e of data.entries) {
    const u = e.url;
    const hash = u.includes('#');
    const base = u.split('#')[0];
    const chNum = (base.match(/chapters\/(\d+)-/) || [])[1];
    const chCrumb = chNum
      ? `${parts.labelByChapter[base] || 'AI Engineering'} · Chapter ${parseInt(chNum, 10)}`
      : 'AI Engineering';
    const section = String(e.section || '').replace(/\s+#$/, '');
    const tag = e.section ? (e.kind === 'chapter' ? 'Section' : e.kind) : '';
    let kind = 'section';
    let crumb = 'AI Engineering';
    let extra = {};

    if (e.kind === 'chapter' && !hash) {
      kind = 'chapter';
      crumb = chCrumb;
      extra = { part: parts.labelByChapter[base] || 'Part' };
    } else if (e.kind === 'part' && !hash) {
      kind = 'part';
      crumb = 'AI Engineering';
      extra = { tag: 'Part' };
    } else if (e.kind === 'project' && !hash) {
      kind = 'lab';
      crumb = 'AI Engineering · Project';
      extra = { tag: 'Project' };
    } else if (e.kind === 'appendix' && !hash) {
      kind = 'section';
      crumb = 'AI Engineering · Appendix';
      extra = { tag: 'Appendix' };
    } else if (e.kind === 'page' && !hash) {
      kind = 'section';
      crumb = 'AI Engineering';
      extra = { tag: 'Page' };
    } else {
      // Every hashed entry is a section inside its parent page/chapter.
      kind = 'section';
      crumb = chNum ? `${chCrumb} · ${section}` : `AI Engineering · ${section || e.kind}`;
      extra = { tag: tag.charAt(0).toUpperCase() + tag.slice(1) };
    }

    // Hashed entries are indexed under their section heading (that is the
    // text the reader sees at the anchor). Keep the old chapter-level title as
    // `oldTitle` so the coverage check can prove every legacy record survived.
    // A "#" at the end of a heading is its link sign, not part of the title.
    const title = (e.section && hash ? e.section : e.title).replace(/\s+#$/, '');
    if (title !== e.title) extra.oldTitle = e.title;
    out.push(rec('ai-engineering', kind, title, crumb, siteUrl('ai-engineering', u), hash ? e.text || e.excerpt : withoutPageLabels(base, e.text || e.excerpt), extra));
  }

  // AI part landing pages (labelled with the real Part number + name from the index).
  // search-data already lists 10 part pages; keep those, just enrich their crumbs above.

  // Glossary terms from appendix/b-glossary.html (not present in search-data.js).
  const gl = read('ai-engineering/appendix/b-glossary.html');
  const dtRe = /<dt id="term-[^"]+"><strong>([\s\S]*?)<\/strong><\/dt>\s*<dd>([\s\S]*?)<\/dd>/g;
  let m;
  while ((m = dtRe.exec(gl))) {
    out.push(rec(
      'ai-engineering', 'term', text(m[1]), 'AI Engineering · Glossary · Appendix B',
      siteUrl('ai-engineering', 'appendix/b-glossary.html') + '#' + (m[0].match(/id="(term-[^"]+)"/) || [])[1],
      m[2], { tag: 'Term' }
    ));
  }

  // Chapter 1 authored term list (chapter01-terms.js), a second real glossary.
  const t1 = loadGlobal('ai-engineering/assets/data/chapter01-terms.js', 'CHAPTER01_TERMS');
  for (const t of t1.terms || []) {
    out.push(rec(
      'ai-engineering', 'term', t.label, `AI Engineering · ${t.chapter}`,
      siteUrl('ai-engineering', `chapters/${t.href}`), t.definition, { tag: 'Term' }
    ));
  }

  return { records: uniqueBy(out), parts };
}

function buildNode(book) {
  const data = loadGlobal(`${book}/assets/search-index.js`, 'BOOK_INDEX');
  const parts = nodeParts(book);
  const out = [];

  // Real part landing rows: Part I · Foundations, linked to the #part- anchor.
  // The blurb is the book's own one-line description of the part.
  for (const [slug, p] of Object.entries(parts)) {
    out.push(rec(book, 'part', p.label, byId[book].name, siteUrl(book, `index.html#part-${slug}`), p.blurb, { tag: 'Part' }));
  }

  for (const e of data) {
    let kind = 'section', crumb = byId[book].name, extra = {};
    if (e.k === 'c') {
      kind = 'chapter';
      const partLabel = parts[e.p]?.label || (e.c || 'Chapter');
      crumb = `${byId[book].name} · ${partLabel}`;
      if (e.n) crumb += ` · Chapter ${e.n}`;
      extra = { part: partLabel, of: e.m };
    } else if (e.k === 's') {
      kind = 'section';
      crumb = `${byId[book].name} · ${e.c || ''}`;
      extra = { tag: 'Section' };
    } else if (e.k === 't') {
      kind = 'term';
      crumb = `${byId[book].name} · ${e.c || 'Glossary'}`;
      extra = { tag: 'Term' };
    } else if (e.k === 'p') {
      kind = 'section';
      crumb = `${byId[book].name} · Page`;
      extra = { tag: 'Page' };
    }
    out.push(rec(book, kind, e.t, crumb, siteUrl(book, e.u), e.d || e.t, extra));
  }
  return { records: uniqueBy(out), parts };
}

function buildPixels() {
  const html = read('url-to-pixels/index.html');
  const out = [];
  const zones = {};
  for (const m of html.matchAll(/<header class="zone-head" data-zone="([a-z]+)" id="([^"]+)" data-zname="([^"]+)">([\s\S]*?)<\/header>/g)) {
    zones[m[1]] = { name: decode(m[3]), blurb: text((m[4].match(/<p>([\s\S]*?)<\/p>/) || [])[1] || '') };
  }
  // Part-like zone rows, using the page's own description of each place.
  for (const [slug, z] of Object.entries(zones)) {
    const anchor = slug === 'hw' ? 'keys' : slug === 'br' ? 'br' : slug === 'net' ? 'net' : slug === 'srv' ? 'srv' : slug === 'rd' ? 'rd' : 'os';
    out.push(rec('url-to-pixels', 'part', z.name, 'What Happens When · six places', siteUrl('url-to-pixels', `index.html#z-${anchor}`), z.blurb, { tag: 'Place' }));
  }

  // The 24 numbered stages. `data-t` is the plain-text title.
  const stageRe = /<section class="stage" data-zone="([a-z]+)" id="(s\d+)" data-t="([^"]+)">([\s\S]*?)<\/section>/g;
  let m, i = 0;
  while ((m = stageRe.exec(html))) {
    i += 1;
    const zone = zones[m[1]]?.name || m[1];
    const plain = (m[4].match(/<p class="plain">([\s\S]*?)<\/p>/) || [])[1] || '';
    out.push(rec(
      'url-to-pixels', 'step', decode(m[3]), `What Happens When · ${zone} · stage ${i} of 24`,
      siteUrl('url-to-pixels', `index.html#${m[2]}`), plain,
      { step: i, of: 24, tag: zone }
    ));
  }

  // Source chips, with publisher + one-line rationale from the page's META table.
  const metaSrc = (html.match(/var META=(\{[\s\S]*?\n  \});/) || [])[1] || '{}';
  const metaSandbox = {};
  vm.createContext(metaSandbox);
  vm.runInContext(`META = ${metaSrc};`, metaSandbox);
  const META = metaSandbox.META || {};
  const TYPES = { std: 'Standard', doc: 'Official documentation', ann: 'Vendor announcement', ref: 'Article or reference', test: 'Direct check' };
  const seen = new Set();
  for (const p of html.matchAll(/<p class="src">([\s\S]*?)<\/p>/g)) {
    for (const a of p[1].matchAll(/<a href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const url = decode(a[1]);
      if (seen.has(url)) continue;
      seen.add(url);
      const meta = META[url] || ['ref', '', ''];
      out.push(rec(
        'url-to-pixels', 'source', text(a[2]),
        `What Happens When · Sources · ${TYPES[meta[0]] || 'Reference'}`,
        siteUrl('url-to-pixels', 'index.html#sources'),
        `${meta[1] ? meta[1] + ' — ' : ''}${meta[2] || ''} ${url}`,
        { tag: TYPES[meta[0]] || 'Reference' }
      ));
    }
    for (const b of p[1].matchAll(/<button type="button" class="tst" data-how="([^"]+)">([\s\S]*?)<\/button>/g)) {
      const title = text(b[2]);
      const key = `test:${title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(rec('url-to-pixels', 'source', title, 'What Happens When · Sources · Direct check', siteUrl('url-to-pixels', 'index.html#sources'), decode(b[1]), { tag: 'Direct check' }));
    }
  }
  return { records: uniqueBy(out), parts: zones };
}

/* ---------------------------------------------------------- figure steps */

// Count-steps.mjs finds playable figures the same way: <figure data-player>
// containing one or more <ol class="steps">. Each <li> is an authored step.
// URLs are real step deep links: chapter.html?step=N#figure-id (1-based).
// packages/book-kit/assets/figures.js opens the figure at step N on load.
function walkHtml(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkHtml(full, base));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) out.push(full);
  }
  return out.sort();
}

function extractSteps(book) {
  const out = [];
  const chapterStats = {}; // site-relative chapter url -> {figures, steps}
  const dir = path.join(PUBLIC, book);
  for (const file of walkHtml(dir)) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    const html = fs.readFileSync(file, 'utf8');
    const chapterTitle = text((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '') || byId[book].name;
    const chapterUrl = siteUrl(book, rel);
    const figureRe = /<figure\b([^>]*)>([\s\S]*?)<\/figure>/g;
    let fm;
    while ((fm = figureRe.exec(html)) !== null) {
      if (!/\bdata-player\b/.test(fm[1])) continue;
      const id = (fm[1].match(/\bid="([^"]+)"/) || [])[1] || '';
      if (!id) continue;
      const body = fm[2];
      const svgTitle = text((body.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || '');
      const caption = text((body.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/) || [])[1] || '');
      const lists = [...body.matchAll(/<ol class="steps"[^>]*>([\s\S]*?)<\/ol>/g)];
      const steps = lists.flatMap((l) => [...l[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((li) => text(li[1]))).filter(Boolean);
      if (!steps.length) continue;
      const stats = chapterStats[chapterUrl] || (chapterStats[chapterUrl] = { figures: 0, steps: 0 });
      stats.figures += 1;
      stats.steps += steps.length;
      steps.forEach((bodyText, i) => {
        const url = `${chapterUrl}?step=${i + 1}#${id}`;
        const sentence = bodyText.match(/^.+?[.!?](?=\s|$)/);
        const first = sentence ? sentence[0] : bodyText;
        const title = first.length > 92 ? first.slice(0, 89).trimEnd() + '…' : first;
        const snip = bodyText + (caption ? `  ·  ${caption}` : '');
        out.push(rec(book, 'step', title, `${chapterTitle} · step ${i + 1} of ${steps.length}`, url, snip, {
          step: i + 1, of: steps.length, tag: 'Step', caption, figure: svgTitle,
        }));
      });
    }
  }
  // Keep every authored <li>, even when two steps share a title: the step
  // number is part of the identity, not the title.
  const seen = new Set();
  const records = out.filter((r) => {
    const key = `${r.book}|${r.url}|${r.step}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { records, chapterStats };
}

/* ------------------------------------------------------------ url checking */

function checkUrls(records) {
  const failures = [];
  const htmlCache = new Map();
  let ok = 0, fragments = 0, fragmentsOk = 0;
  for (const r of records) {
    const [withQuery, hash] = r.url.split('#');
    const filePath = withQuery.split('?')[0];
    if (/^https?:\/\//.test(filePath)) {
      failures.push({ url: r.url, reason: 'external URL in url field' });
      continue;
    }
    if (!exists(filePath)) {
      failures.push({ url: r.url, reason: 'file not found under public/' });
      continue;
    }
    ok += 1;
    if (!hash) continue;
    fragments += 1;
    if (!htmlCache.has(filePath)) htmlCache.set(filePath, read(filePath));
    const html = htmlCache.get(filePath);
    if (html.includes(`id="${hash}"`) || html.includes(`id='${hash}'`) || html.includes(`name="${hash}"`)) {
      fragmentsOk += 1;
    } else {
      failures.push({ url: r.url, reason: 'fragment not found in target file' });
    }
  }
  return {
    total: records.length, ok, failed: failures.length,
    fragments, fragmentsOk,
    failures: failures.slice(0, 40),
  };
}

/* ------------------------------------------------------------------- sizes */

const gzip = (s) => zlib.gzipSync(Buffer.from(s), { level: 9 }).length;
const bytes = (s) => Buffer.byteLength(s, 'utf8');

/* --------------------------------------------------------------------- main */

const bookRecords = buildBooks();
const ai = buildAI();
const nodeSd = buildNode('system-design');
const nodeSql = buildNode('sql-and-nosql');
const nodeAuth = buildNode('authentication-and-security');
const pixels = buildPixels();
// Playable figure steps: Node books only — AI figures have no <ol class="steps">.
const stepSd = extractSteps('system-design');
const stepSql = extractSteps('sql-and-nosql');
const stepAuth = extractSteps('authentication-and-security');
const stepAi = extractSteps('ai-engineering');

// Main files load first; step files are fetched in the background afterwards
// so the first useful payload stays small.
const groups = {
  books: bookRecords,
  'ai-engineering': ai.records,
  'system-design': nodeSd.records,
  'sql-and-nosql': nodeSql.records,
  'authentication-and-security': nodeAuth.records,
  'url-to-pixels': pixels.records,
};
const stepGroups = {
  'ai-engineering': stepAi.records,
  'system-design': stepSd.records,
  'sql-and-nosql': stepSql.records,
  'authentication-and-security': stepAuth.records,
  'url-to-pixels': [],
};
// The hands-on labs, found by title, goal or the title of a task.
for (const lab of readLabs()) {
  if (!exists(`labs/${lab.id}.html`)) continue;
  groups[lab.book].push(rec(lab.book, 'lab', lab.title, `Lab · ${lab.bookName} · ${lab.at.title || lab.at.name || lab.at.slug}`, `labs/${lab.id}.html`, `${lab.goal || ''} Tasks: ${lab.tasks.map((t) => t.title).join(' · ')}`));
}
for (const name of Object.keys(groups)) groups[name] = dropRemoved(groups[name]);
for (const name of Object.keys(stepGroups)) stepGroups[name] = dropRemoved(stepGroups[name]);
for (const records of [...Object.values(groups), ...Object.values(stepGroups)]) finalCrumbs(records);
const chapterStats = { ...stepSd.chapterStats, ...stepSql.chapterStats, ...stepAuth.chapterStats, ...stepAi.chapterStats };

const partSources = {
  'ai-engineering': ai.parts, 'system-design': nodeSd.parts,
  'sql-and-nosql': nodeSql.parts, 'authentication-and-security': nodeAuth.parts,
  'url-to-pixels': pixels.parts,
};
const partList = (id) => {
  if (id === 'ai-engineering') return Object.values(ai.parts.labelByPath);
  return Object.entries(partSources[id]).map(([slug, p]) =>
    typeof p === 'string' ? p : (p.label || p.name || slug));
};

const allMain = Object.values(groups).flat();
const allSteps = Object.values(stepGroups).flat();
const all = [...allMain, ...allSteps];
addAliases(all);

const catalog = {
  source: 'read-only build from public/ (see scripts/build-search-index.mjs)',
  loading: 'per-book main files first; <book>-steps.json fetched in the background',
  books: BOOKS.map((b) => {
    const records = groups[b.id];
    const byKind = {};
    for (const r of records) byKind[r.kind] = (byKind[r.kind] || 0) + 1;
    return {
      id: b.id, name: b.name, short: b.short, home: b.home, shelfCount: b.shelfCount,
      file: `${b.id}.json`, stepsFile: `${b.id}-steps.json`,
      jsFile: `${b.id}.js`, stepsJsFile: `${b.id}-steps.js`,
      count: records.length, stepCount: stepGroups[b.id].length, kinds: byKind,
      parts: partList(b.id),
    };
  }),
  chapterStats,
  totals: {
    records: all.length,
    chapters: all.filter((r) => r.kind === 'chapter').length,
    sections: all.filter((r) => r.kind === 'section').length,
    terms: all.filter((r) => r.kind === 'term').length,
    steps: all.filter((r) => r.kind === 'step').length,
    // The labs and the AI book's projects share one kind, but they are two different counts.
    labs: all.filter((r) => r.kind === 'lab' && r.url.startsWith('labs/')).length,
    projects: all.filter((r) => r.kind === 'lab' && !r.url.startsWith('labs/')).length,
    sources: all.filter((r) => r.kind === 'source').length,
    parts: all.filter((r) => r.kind === 'part').length,
    books: bookRecords.length,
    playableFigures: Object.values(chapterStats).reduce((n, s) => n + s.figures, 0),
  },
};

const pretty = (v) => JSON.stringify(v);
const files = {
  catalog: catalog,
  books: groups.books,
  ...groups,
  ...Object.fromEntries(Object.entries(stepGroups).map(([name, records]) => [`${name}-steps`, records])),
};
for (const [name, data] of Object.entries(files)) {
  const json = pretty(data);
  fs.writeFileSync(path.join(OUT, `${name}.json`), json);
  // Script-loadable twin for file:// pages (fetch is unavailable there).
  fs.writeFileSync(path.join(OUT, `${name}.js`),
    `window.ZI_SEARCH = window.ZI_SEARCH || {};\nZI_SEARCH[${JSON.stringify(`${name}.json`)}] = ${json};\n`);
}

const urlCheck = checkUrls(all);

const sizeOf = (records) => ({ records: records.length, raw: bytes(pretty(records)), gzip: gzip(pretty(records)) });
const sizes = {
  note: 'raw = UTF-8 bytes of the written JSON; gzip = zlib level 9 bytes.',
  perBook: Object.fromEntries(BOOKS.map((b) => [b.id, {
    main: sizeOf(groups[b.id]), steps: sizeOf(stepGroups[b.id]),
  }])),
  merged: { records: all.length, raw: bytes(pretty(all)), gzip: gzip(pretty(all)) },
  mergedMain: sizeOf(allMain),
  mergedSteps: sizeOf(allSteps),
  firstUseful: {
    note: 'catalog + books + current-book main file (steps load afterwards).',
    raw: bytes(pretty(catalog)) + bytes(pretty(groups.books)) + Math.max(...BOOKS.map((b) => bytes(pretty(groups[b.id])))),
    gzip: gzip(pretty(catalog)) + gzip(pretty(groups.books)) + Math.max(...BOOKS.map((b) => gzip(pretty(groups[b.id])))),
  },
};
console.log('Wrote 12 JSON index files and 12 script-loadable .js twins to', OUT);
console.log('Totals:', JSON.stringify(catalog.totals));
console.log('URL check:', urlCheck.total, 'checked,', urlCheck.ok, 'files resolve,', urlCheck.fragmentsOk, '/', urlCheck.fragments, 'fragments resolve,', urlCheck.failed, 'fail');
if (urlCheck.failures.length) console.log('First failures:', JSON.stringify(urlCheck.failures.slice(0, 10), null, 2));
console.log('Sizes (bytes raw/gzip):');
for (const b of BOOKS) {
  const s = sizes.perBook[b.id];
  console.log(`  ${b.id.padEnd(28)} main ${String(s.main.records).padStart(5)}  ${String(s.main.raw).padStart(9)} / ${String(s.main.gzip).padStart(8)}   steps ${String(s.steps.records).padStart(5)}  ${String(s.steps.raw).padStart(9)} / ${String(s.steps.gzip).padStart(8)}`);
}
console.log(`  ${'MERGED'.padEnd(28)}      ${String(all.length).padStart(5)}  ${String(sizes.merged.raw).padStart(9)} / ${String(sizes.merged.gzip).padStart(8)}`);
console.log(`  first useful (gzip)                         ${sizes.firstUseful.gzip}`);
if (urlCheck.failed) process.exitCode = 1;
// A preview shows what a chapter is about, not the labels above its title.
const labelled = groups['ai-engineering'].filter((r) => r.kind === 'chapter' && /^(?:AI Engineering \/|Chapter \d+ of \d+)/.test(r.snippet));
if (labelled.length) {
  console.error(`${labelled.length} chapter preview(s) start with the breadcrumb, such as ${labelled[0].url}: has its class changed (PAGE_LABEL)?`);
  process.exitCode = 1;
}
