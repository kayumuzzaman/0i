// Shared static build for the three Node books. No dependencies; Node 18+.
// Each project's build.mjs is a thin wrapper: import { buildBook } from the kit
// and call it with that project's root. CLI options (--out, --only, --strict)
// and SITE_URL are read from process.argv / process.env as before.
//
// The kit is the SQL and NoSQL build (the superset). Features a book does not
// use are conditional; see README.md for every "kit" option in book.config.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const argOf = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const KIT_ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets');

export async function buildBook({ root, outDir, siteUrl: siteUrlOverride, strict: strictOverride, sharedBase: sharedBaseOverride } = {}) {
const ROOT = path.resolve(root);
const SRC = path.join(ROOT, 'src');
const OUT = outDir ? path.resolve(outDir) : argOf('--out') ? path.resolve(argOf('--out')) : path.join(ROOT, 'dist');
const ONLY = argOf('--only') ? new Set(argOf('--only').split(',').map((x) => x.trim()).filter(Boolean)) : null;

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'book.config.json'), 'utf8'));
const kit = config.kit || {};
// D2: the book colour comes from <html data-book>. Standalone builds use the
// project folder name; a book may override it under kit.book.
const BOOK_SLUG = kit.book || path.basename(ROOT);
// Shared assets live at the site root in the monorepo (../shared/ from a book) and
// beside a standalone book's output (shared/). The site build sets
// SITE_SHARED_BASE=../shared/; a lone `node build.mjs` uses the default.
const SHARED_SRC = path.resolve(ROOT, '../../shared');
const sharedBase = sharedBaseOverride || process.env.SITE_SHARED_BASE || kit.sharedBase || 'shared/';
const sharedPrefix = sharedBase.endsWith('/') ? sharedBase : `${sharedBase}/`;
// D2: every book page loads the shared design layer before the kit's own CSS.
// zi.js also runs before the book scripts (deferred scripts execute in order).
const sharedHead = [
  // S9: preload the two 400-weight text fonts so the swap cannot shift layout.
  `<link rel="preload" as="font" type="font/woff2" crossorigin href="${sharedPrefix}fonts/atkinson-hyperlegible-latin-400-normal.woff2">`,
  `<link rel="preload" as="font" type="font/woff2" crossorigin href="${sharedPrefix}fonts/jetbrains-mono-latin-400-normal.woff2">`,
  `<link rel="stylesheet" href="${sharedPrefix}fonts.css">`,
  `<link rel="stylesheet" href="${sharedPrefix}tokens.css">`,
  `<link rel="stylesheet" href="${sharedPrefix}base.css">`,
  `<link rel="stylesheet" href="${sharedPrefix}components.css">`,
  `<link rel="stylesheet" href="${sharedPrefix}iso/iso.css">`,
  `<script src="${sharedPrefix}zi.js" defer></script>`,
  // S4: palette.js injects palette.css itself on first open; only the script
  // is deferred onto every page.
  `<script src="${sharedPrefix}search/palette.js" defer></script>`,
].join('\n');
const outline = JSON.parse(fs.readFileSync(path.join(SRC, 'outline.json'), 'utf8'));
// SITE_URL beats book.config.json so the monorepo site build can set the final address.
const siteUrl = ((siteUrlOverride || process.env.SITE_URL || config.siteUrl || '')).replace(/\/+$/, '');
// Glossary detail and recorded SQL results exist only in books that ship those source folders.
const GLOSS_DETAIL = fs.existsSync(path.join(SRC, 'glossary'));
const HAS_RESULTS = fs.existsSync(path.join(SRC, 'results'));

// A chapter chip (level, WorkSphere stage, ...) is declared per book, not invented by the kit.
const stageChip = (meta) => {
  if (!kit.stageMeta) return '';
  const value = meta[kit.stageMeta];
  return value ? `<span class="pill stage zi-chip is-ok">${esc((kit.stagePrefix || '') + value)}</span>` : '';
};

// ---------------------------------------------------------------- helpers

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');
const stripTags = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
const slugify = (s) => stripTags(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

const plain = (s) => s.replace(/\u0000\d+\u0000/g, ' ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
// UI2: the generated Copy button is chrome, not prose. Remove just its label
// before counting so adding the button does not change "N minute read".
const wordsOf = (html) => stripTags(html.replace(/<button type="button" class="zi-code-copy copy-btn">Copy<\/button>/g, '')).split(' ').length;

// The sentence that contains a defined term, used as its glossary entry.
function sentenceAround(html, start, len) {
  const OPEN = /<(p|li|td|th|dd|aside|figcaption|div|h[1-6])\b[^>]*>/g;
  const CLOSE = /<\/(p|li|td|th|dd|aside|figcaption|div|h[1-6])>/;
  const before = html.slice(Math.max(0, start - 1200), start);
  let cut = 0;
  for (const m of before.matchAll(OPEN)) cut = m.index + m[0].length;
  const afterRaw = html.slice(start + len, start + len + 1200);
  const close = afterRaw.search(CLOSE);
  const block = `${before.slice(cut)}\u0001${html.slice(start, start + len)}\u0002${close >= 0 ? afterRaw.slice(0, close) : afterRaw}`;
  const text = plain(block);
  const pre = text.slice(0, text.indexOf('\u0001'));
  const term = text.slice(text.indexOf('\u0001') + 1, text.indexOf('\u0002'));
  const post = text.slice(text.indexOf('\u0002') + 1);
  const ends = [...pre.matchAll(/[.?!:]["”)]?\s+(?=[A-Z“"(0-9])/g)];
  const head = ends.length ? pre.slice(ends[ends.length - 1].index + ends[ends.length - 1][0].length) : pre;
  const stop = post.search(/[.?!]["”)]?(\s|$)/);
  const rest = stop >= 0 ? post.slice(0, stop + 1) : post;
  let out = `${head}${term}${rest}`.replace(/\s+/g, ' ').trim();
  if (out.length > 240) out = `${out.slice(0, 237).replace(/\s+\S*$/, '')}…`;
  return out;
}

const terms = [];
const mcqIds = new Set();

function readSource(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const m = raw.match(/^\s*<!--meta\s*([\s\S]*?)-->/);
  let meta = {};
  let body = raw;
  if (m) {
    meta = JSON.parse(m[1]);
    body = raw.slice(m[0].length);
  }
  return { meta, body };
}

// ---------------------------------------------------------------- outline

let counter = 0;
const chapters = [];
outline.parts.forEach((part, pi) => {
  part.roman = ROMAN[pi];
  part.chapters.forEach((ch) => {
    counter += 1;
    ch.number = counter;
    ch.part = part;
    ch.file = path.join(SRC, 'chapters', `${ch.slug}.html`);
    ch.written = fs.existsSync(ch.file);
    ch.url = `${ch.slug}.html`;
    chapters.push(ch);
  });
});
const bySlug = new Map(chapters.map((c) => [c.slug, c]));
const written = chapters.filter((c) => c.written);

const pages = (outline.appendices || []).map((p) => ({
  ...p,
  file: path.join(SRC, 'pages', `${p.slug}.html`),
  url: `${p.slug}.html`,
  isPage: true,
})).filter((p) => fs.existsSync(p.file));
pages.forEach((p) => bySlug.set(p.slug, p));

// Authored <aside class="mine">…</aside> notes are book content and stay in
// their chapters. The reader-side highlight/notes feature and its collected
// notes.html page were removed in NAV3 round 2 (CONTRACTS-2 §F).
const NOTE_RE = /<aside class="mine">([\s\S]*?)<\/aside>/g;

// ---------------------------------------------------------------- code highlighting

const TS_KEYWORDS = new Set(('abstract as async await break case catch class const continue declare default delete do else enum export extends ' +
  'false finally for from function get if implements import in instanceof interface is keyof let namespace new null of private protected public ' +
  'readonly return satisfies set static super switch this throw true try type typeof undefined var void while yield').split(' '));
const TS_TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\b(\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?n?)\b|\b([A-Za-z_$][\w$]*)\b/g;

function highlightTs(code) {
  let out = '';
  let last = 0;
  for (const m of code.matchAll(TS_TOKEN)) {
    out += esc(code.slice(last, m.index));
    const [tok, comment, str, num, word] = m;
    // UI2: emit the shared tok-* syntax classes next to the legacy ones. The
    // text between the spans is unchanged; only class names are added.
    if (comment) out += `<span class="c tok-c">${esc(tok)}</span>`;
    else if (str) out += `<span class="s tok-s">${esc(tok)}</span>`;
    else if (num) out += `<span class="m tok-n">${esc(tok)}</span>`;
    else if (TS_KEYWORDS.has(word)) out += `<span class="k tok-k">${esc(tok)}</span>`;
    else if (/^[A-Z]/.test(word)) out += `<span class="t tok-t">${esc(tok)}</span>`;
    else out += esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(code.slice(last));
}

const SQL_KEYWORDS_BASE = new Set(('add all alter analyze and any as asc begin between by cascade case check column commit concurrently conflict constraint create cross ' +
  'default delete desc distinct do drop else end exists explain false for foreign from full group having if in index inner insert into is isolation join key ' +
  'left level like limit lock materialized not nothing null offset on only or order outer over partition primary references returning right rollback select ' +
  'serializable set share skip table then to transaction true union unique update using vacuum values view when where with').split(' '));
const SQL_KEYWORDS_EXTRA = ('window rows range preceding following unbounded current row filter lateral recursive nulls first last ilike intersect except truncate generated always identity ' +
  'natural fetch next show savepoint release read committed repeatable uncommitted write deferrable restrict action no temporary temp replace schema sequence ' +
  'include verbose buffers timing summary costs format off within grouping sets rollup cube some merge matched overriding system value nowait locked work start').split(' ');
const SQL_KEYWORDS = kit.sqlKeywordsFull
  ? new Set([...SQL_KEYWORDS_BASE, ...SQL_KEYWORDS_EXTRA]) : SQL_KEYWORDS_BASE;
const SQL_TOKEN = /(--[^\n]*)|('(?:''|[^'])*')|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][\w]*)\b/g;

function highlightSql(code) {
  let out = '';
  let last = 0;
  for (const m of code.matchAll(SQL_TOKEN)) {
    out += esc(code.slice(last, m.index));
    const [tok, comment, str, num, word] = m;
    if (comment) out += `<span class="c tok-c">${esc(tok)}</span>`;
    else if (str) out += `<span class="s tok-s">${esc(tok)}</span>`;
    else if (num) out += `<span class="m tok-n">${esc(tok)}</span>`;
    else if (word === word.toUpperCase() && SQL_KEYWORDS.has(word.toLowerCase())) out += `<span class="k tok-k">${esc(tok)}</span>`;
    else out += esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(code.slice(last));
}

function highlightPlain(code, lang) {
  // Shell, HTTP and plain text: escape, and dim # comments in shell.
  if (lang === 'sh') {
    return code.split('\n').map((l) => (/^\s*#/.test(l) ? `<span class="c tok-c">${esc(l)}</span>` : esc(l))).join('\n');
  }
  return esc(code);
}

// Redis CLI sessions: the command after the prompt is bold, replies are plain, # lines are comments.
function highlightRedis(code) {
  return code.split('\n').map((l) => {
    if (/^\s*#/.test(l)) return `<span class="c tok-c">${esc(l)}</span>`;
    const m = l.match(/^((?:[\w.:-]+)?> )(\S+)(.*)$/);
    return m ? `<span class="c tok-c">${esc(m[1])}</span><span class="k tok-k">${esc(m[2])}</span>${esc(m[3])}` : esc(l);
  }).join('\n');
}

const LANG_NAMES = { ts: 'TypeScript', js: 'JavaScript', sql: 'SQL', sh: 'Shell', http: 'HTTP', graphql: 'GraphQL', proto: 'Protocol Buffers',
  ...(kit.langNamesFull ? { json: 'JSON', mongo: 'MongoDB shell', redis: 'Redis CLI', text: 'Output' } : {}) };

function dedent(code) {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
}

const CODE_KINDS = { flawed: 'Flawed: do not use', fixed: 'Corrected', pseudo: 'Pseudocode', illustrative: 'Illustrative', runnable: 'Runnable', config: 'Configuration', trace: 'HTTP trace, fictional values',
  ...(kit.codeKindsFull ? { session: 'Real session', slow: 'Slow', fast: 'Fast' } : {}) };

// HTTP traces: bold request and status lines, tint header names, dim # comments.
function highlightHttp(code) {
  return code.split('\n').map((l) => {
    if (/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) |^HTTP\//.test(l)) return `<span class="t tok-t">${esc(l)}</span>`;
    if (/^\s*#/.test(l)) return `<span class="c tok-c">${esc(l)}</span>`;
    const m = l.match(/^([A-Za-z][A-Za-z0-9-]*):(.*)$/);
    return m ? `<span class="k tok-k">${esc(m[1])}</span>:${esc(m[2])}` : esc(l);
  }).join('\n');
}
// Lines whose comment says ✗ or ✓ get a tinted background, so a flawed line stands out.
function markLines(html) {
  return html.split('\n').map((l) => (l.includes('✗') ? `<span class="ln-bad">${l}</span>` : l.includes('✓') ? `<span class="ln-good">${l}</span>` : l)).join('\n');
}

// ---------------------------------------------------------------- sequence diagrams
// <script type="text/x-seq" data-id="fig-login" data-title="…" data-caption="…" data-scenes="ok=Valid password|bad=Wrong password">
//   actors: Browser | WorkSphere app | PostgreSQL*        (* marks a data store: its messages are drawn in the store color)
//   boundary: Browser                                     (a dashed trust boundary to the right of that actor)
//   [ok bad] Browser -> WorkSphere app : POST /login @ password {err} || What the step means, 6 to 40 words. ## Session: none; Cookie: none
//   [ok] note WorkSphere app : verify Argon2id hash {ok} || …
// -> is a request (sig color), --> a response (ink), {err} draws the failure color, {async} the async color.
// "@ text" names the chip that travels along the arrow when its label is long. "## a: b; c: d" is the state shown after the step.
// Each scene becomes its own drawing in the same frame; the player swaps between them.
const SEQ = { W: 760, top: 46, row: 32, char: 6.4 };
// Width of a header name in the bold 14px label font, by kind of letter (a little too wide rather than too narrow).
const seqNameW = (s) => [...s].reduce((w, c) => w + (/[iljtfrI.,'’()\-/ ]/.test(c) ? 5 : /[mwMW]/.test(c) ? 11.5 : /[A-Z]/.test(c) ? 9.3 : 8), 0);
// A name too wide for its box goes on two lines: broken at its last space, or before the last dot of a host name.
function seqName(s, boxW) {
  if (seqNameW(s) + 6 <= boxW) return [s];
  const i = s.includes(' ') ? s.lastIndexOf(' ') : s.lastIndexOf('.');
  return i > 0 ? [s.slice(0, i), s.slice(i).trim()] : [s];
}
function seqWrap(text, cap) {
  const words = text.split(' '); const lines = []; let cur = '';
  for (const w of words) { if (cur && (cur + ' ' + w).length > cap) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  if (cur) lines.push(cur);
  return lines;
}
function renderSeq(attrStr, spec, doc) {
  const a = Object.fromEntries([...attrStr.matchAll(/data-([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  if (!a.id || !a.title) throw new Error(`${doc.slug}: x-seq needs data-id and data-title`);
  let actors = []; const stores = new Set(); const bounds = []; const steps = [];
  for (const raw of spec.split('\n')) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('actors:')) { actors = line.slice(7).split('|').map((x) => x.trim()).map((x) => { if (x.endsWith('*')) { x = x.slice(0, -1).trim(); stores.add(x); } return x; }); continue; }
    if (line.startsWith('boundary:')) { bounds.push(line.slice(9).trim()); continue; }
    let cont = false;
    if (line.startsWith('& ')) { cont = true; line = line.slice(2).trim(); }
    let paths = null;
    const pm = line.match(/^\[([\w ,-]+)\]\s*/);
    if (pm) { paths = new Set(pm[1].split(/[ ,]+/).filter(Boolean)); line = line.slice(pm[0].length); }
    let state = ''; let desc = '';
    if (line.includes(' ## ')) { [line, state] = [line.slice(0, line.indexOf(' ## ')), line.slice(line.indexOf(' ## ') + 4).trim()]; }
    if (line.includes(' || ')) { [line, desc] = [line.slice(0, line.indexOf(' || ')), line.slice(line.indexOf(' || ') + 4).trim()]; }
    // Flags may come before or after the chip: "label {err} @ chip" and "label @ chip {err}" both work.
    let flags = new Set();
    line = line.replace(/\s*\{((?:err|ok|async)(?:[ ,]+(?:err|ok|async))*)\}/g, (_, f) => { f.split(/[ ,]+/).forEach((x) => flags.add(x)); return ''; }).trim();
    let chip = null;
    if (line.includes(' @ ')) { chip = line.slice(line.indexOf(' @ ') + 3).trim(); line = line.slice(0, line.indexOf(' @ ')); }
    let st;
    if (line.startsWith('note ')) {
      const i = line.indexOf(' : ');
      if (i < 0) throw new Error(`${doc.slug}: bad note in ${a.id}: ${raw}`);
      const who = line.slice(5, i).trim();
      st = { kind: 'note', from: who, to: who, label: line.slice(i + 3).trim() };
    } else {
      const m = line.match(/^(.+?)\s+(-->|->)\s+(.+?)\s+:\s+(.*)$/);
      if (!m) throw new Error(`${doc.slug}: bad step in ${a.id}: ${raw}`);
      st = { kind: 'msg', from: m[1].trim(), to: m[3].trim(), ret: m[2] === '-->', label: m[4].trim() };
    }
    for (const x of [st.from, st.to]) if (!actors.includes(x)) throw new Error(`${doc.slug}: unknown actor "${x}" in ${a.id}`);
    Object.assign(st, { paths, flags, chip, desc, state, cont });
    if (cont && !steps.length) throw new Error(`${doc.slug}: "&" continues a step, but ${a.id} has no step before it`);
    steps.push(st);
  }
  const scenes = a.scenes ? a.scenes.split('|').map((p) => { const i = p.indexOf('='); return { id: p.slice(0, i).trim(), label: p.slice(i + 1).trim() }; }) : [{ id: '', label: '' }];
  const n = actors.length;
  const xs = n === 1 ? [SEQ.W / 2] : actors.map((_, i) => 80 + i * (SEQ.W - 160) / (n - 1));
  const X = Object.fromEntries(actors.map((x, i) => [x, xs[i]]));
  const r1 = (v) => Number(v.toFixed(1));
  const boxW = Math.min(150, (SEQ.W - 160) / Math.max(1, n - 1) - 12);
  const names = actors.map((x) => seqName(x, boxW));
  const extra = names.some((l) => l.length > 1) ? 15 : 0;   // two-line names make every header box taller
  let maxY = 0;
  const groups = []; const lists = [];
  scenes.forEach((sc, si) => {
    const mine = steps.filter((s) => !s.paths || !sc.id || s.paths.has(sc.id));
    if (!mine.length) throw new Error(`${doc.slug}: scene "${sc.id}" in ${a.id} has no steps`);
    let y = SEQ.top + extra + 8;
    const parts = [];
    const items = [];
    let k = 0;
    mine.forEach((s) => {
      if (!s.cont) k += 1;
      const label = s.cont ? s.label : `${k}. ${s.label}`;
      const cls = s.flags.has('err') ? 'fault' : s.flags.has('async') ? 'async' : s.flags.has('ok') ? 'store' : '';
      if (s.kind === 'msg') {
        const x1 = X[s.from]; const x2 = X[s.to];
        const span = Math.abs(x2 - x1);
        const lines = seqWrap(label, Math.max(16, Math.floor((span - 10) / SEQ.char)));
        y += (lines.length - 1) * 14 + 16;
        const color = cls || (stores.has(s.from) || stores.has(s.to) ? 'store' : s.ret ? '' : 'sig');
        const edge = `<path class="e${color ? ' ' + color : ''}${s.ret && !cls ? ' dash' : ''}" d="M${r1(x1 + (x2 > x1 ? 1 : -1))} ${y}H${r1(x2 + (x2 > x1 ? -1 : 1))}"/>`;
        const texts = lines.map((ln, j) => `<text class="ts mid lbl" x="${r1((x1 + x2) / 2)}" y="${y - 6 - (lines.length - 1 - j) * 14}">${esc(ln)}</text>`).join('');
        parts.push(`<g data-s="${k}">${edge}${texts}</g>`);
        y += SEQ.row - 16;
      } else {
        const x = X[s.from];
        const lines = seqWrap(label, 34);
        const w = Math.min(300, Math.max(...lines.map((l) => l.length)) * SEQ.char + 20);
        const bx = Math.min(Math.max(4, x - w / 2), SEQ.W - 4 - w);
        const h = lines.length * 15 + 9;
        y += 6;
        const texts = lines.map((ln, j) => `<text class="ts mid" x="${r1(bx + w / 2)}" y="${y + 16 + j * 15}">${esc(ln)}</text>`).join('');
        parts.push(`<g data-s="${k}" data-packet="none"><rect class="n ${cls || 'sunk'}" x="${r1(bx)}" y="${y}" width="${r1(w)}" height="${h}" rx="5"/>${texts}</g>`);
        y += h + 8;
      }
      const chipOf = (x) => (x.kind !== 'msg' ? 'none' : x.chip || (x.label.length > 28 ? (() => { const cut = x.label.split(/ \+ | \(|, /)[0]; return cut.length <= 28 ? cut : cut.split(' ').slice(0, 3).join(' ').slice(0, 28); })() : x.label));
      if (s.cont) {
        // Another message in the same step: the chips travel one after the other.
        const prev = items[items.length - 1];
        const prevStep = mine[mine.indexOf(s) - 1];
        const first = prev.match(/ data-msg="([^"]*)"/);
        const list = (first ? first[1] : escAttr(chipOf(prevStep))) + '|' + escAttr(chipOf(s));
        items[items.length - 1] = first ? prev.replace(/ data-msg="[^"]*"/, ` data-msg="${list}"`) : prev.replace('<li', `<li data-msg="${list}"`);
        return;
      }
      let msgAttr = '';
      if (s.kind === 'msg') {
        const plainLabel = s.label;
        if (s.chip) msgAttr = ` data-msg="${escAttr(s.chip)}"`;
        else if (plainLabel.length > 28) {
          const cut = plainLabel.split(/ \+ | \(|, /)[0];
          msgAttr = ` data-msg="${escAttr(cut.length <= 28 ? cut : cut.split(' ').slice(0, 3).join(' ').slice(0, 28))}"`;
        }
      } else msgAttr = ' data-msg="none"';
      const stateAttr = s.state ? ` data-state="${escAttr(s.state)}"` : '';
      const said = s.desc || esc(s.label) + '.';
      items.push(`  <li${msgAttr}${stateAttr}>${said}</li>`);
    });
    maxY = Math.max(maxY, y);
    groups.push(sc.id ? `<g data-scene="${sc.id}"${si ? ' class="alt"' : ''}>${parts.join('\n')}</g>` : parts.join('\n'));
    lists.push(`<ol class="steps"${sc.id ? ` data-scene="${sc.id}" data-label="${escAttr(sc.label)}"` : ''}>\n${items.join('\n')}\n</ol>`);
  });
  const H = maxY + 18;
  const head = actors.map((x, i) => {
    const at = r1(X[x]); const lines = names[i]; const y0 = 23 + (extra ? (lines.length > 1 ? -1 : 7) : 0);
    return `<rect class="n${stores.has(x) ? ' store' : ''}" x="${r1(X[x] - boxW / 2)}" y="4" width="${r1(boxW)}" height="${28 + extra}" rx="6"/>${lines.map((ln, j) => `<text class="tb mid" x="${at}" y="${y0 + j * 15}">${esc(ln)}</text>`).join('')}<line class="axis" x1="${at}" y1="${32 + extra}" x2="${at}" y2="${H - 6}"/>`;
  }).join('\n');
  const bnd = bounds.map((b) => { const i = actors.indexOf(b); if (i < 0 || i === n - 1) throw new Error(`${doc.slug}: bad boundary in ${a.id}`); const bx = r1((xs[i] + xs[i + 1]) / 2); return `<line class="grp bnd" x1="${bx}" y1="${36 + extra}" x2="${bx}" y2="${H}"/><text class="ts bnd-t" x="${bx + 5}" y="${H - 4}">trust boundary</text>`; }).join('\n');
  const tid = `${a.id}-t`, did = `${a.id}-d`;
  const descText = `A sequence between ${actors.join(', ')}. ` + steps.filter((s, i, all) => all.findIndex((t) => t.label === s.label && t.from === s.from) === i).map((s) => (s.kind === 'msg' ? `${s.from} to ${s.to}: ${s.label}.` : `${s.from}: ${s.label}.`)).join(' ');
  return `<figure class="fig wide${scenes.length > 1 ? ' swap' : ''}" id="${a.id}">
<div class="frame">
<svg class="dg" viewBox="0 0 ${SEQ.W} ${H}" role="group" aria-labelledby="${tid} ${did}">
<title id="${tid}">${esc(a.title)}</title>
<desc id="${did}">${esc(descText)}</desc>
${bnd}
${head}
${groups.join('\n')}
</svg>
</div>
${lists.join('\n')}
<figcaption>${a.caption || esc(a.title) + '.'}</figcaption>
</figure>`;
}

// ---------------------------------------------------------------- runnable SQL
// <pre data-lang="sql" data-run="shop">…</pre> is run against real PostgreSQL by tools/results.mjs, which
// saves what came back in src/results/<slug>.json. The build prints that result under the query, so the
// page is complete without scripts; assets/sqlbox.js then lets the reader edit the query and run it.
//   data-run="shop|big"   which database (big = shop plus the large tables of the index chapter)
//   data-reset="1"        start from freshly seeded data before this block
//   data-expect="error"   the block is meant to fail; the error message is the result
//   data-max="12"         how many rows to print (default 12)
//   data-show="none"      run it, print no result (setup statements)
const WRITES_RE = /\b(insert|update|delete|merge|create|alter|drop|truncate|begin|commit|rollback|set|setval|nextval|grant|revoke|analyze|vacuum|refresh|copy|call|lock|savepoint|release|prepare|execute|reindex|cluster|comment)\b/i;
const blockHash = (db, reset, src) => createHash('sha1').update(`${db}\n${reset ? 'reset' : ''}\n${src}`).digest('hex').slice(0, 12);
const resultsCache = new Map();
function resultsFor(slug) {
  if (!resultsCache.has(slug)) {
    const f = path.join(SRC, 'results', `${slug}.json`);
    resultsCache.set(slug, { list: fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).blocks : [], next: 0 });
  }
  return resultsCache.get(slug);
}
function plural(n, word) { return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`; }
function renderResult(res, max) {
  if (res.kind === 'error') return `<div class="qr qr-err"><div class="qr-head"><span class="qr-label">Result</span><span class="qr-count">Error</span></div><pre class="qr-msg">${esc(res.message)}</pre></div>`;
  if (res.kind === 'ok') return `<div class="qr qr-ok"><div class="qr-head"><span class="qr-label">Result</span><span class="qr-count">${esc(res.note)}</span></div></div>`;
  if (res.columns.length === 1 && res.columns[0] === 'QUERY PLAN') {
    return `<div class="qr qr-plan"><div class="qr-head"><span class="qr-label">Query plan</span><span class="qr-count">${plural(res.rows.length, 'line')}</span></div><pre class="qr-msg">${esc(res.rows.map((r) => r[0]).join('\n'))}</pre></div>`;
  }
  const total = res.total != null ? res.total : res.rows.length;
  const shown = res.rows.slice(0, max);
  const head = res.columns.map((c, i) => `<th${res.align[i] ? ' class="num"' : ''}>${esc(c)}</th>`).join('') + '<th class="qr-fill" aria-hidden="true"></th>';
  const body = shown.map((r) => `<tr>${r.map((v, i) => (v === null ? '<td class="null">NULL</td>' : `<td${res.align[i] ? ' class="num"' : ''}>${esc(v)}</td>`)).join('')}<td class="qr-fill"></td></tr>`).join('\n');
  const count = total > shown.length ? `${plural(total, 'row')}, first ${shown.length} shown` : plural(total, 'row');
  return `<div class="qr"><div class="qr-head"><span class="qr-label">Result</span><span class="qr-count">${count}</span></div><div class="qr-scroll"><table class="qr-table"><thead><tr>${head}</tr></thead><tbody>\n${body}\n</tbody></table></div></div>`;
}

// ---------------------------------------------------------------- row-flow figures
// <script type="text/x-rows" data-id="fig-inner-join" data-title="…" data-caption="…">
//   table customers: id | name            a table that is there from the start (rows follow, one per line)
//   1 | Ayesha
//   result joined "The result": name | order_id     a table whose rows appear when a step sends them there
//   Ayesha | 1001
//   layout: customers / orders | joined   columns left to right separated by |, tables stacked with /
//   step customers.1 orders.1 -> joined.1 || What happens, 6 to 40 words. ## Rows read: 2; Rows out: 1
// </script>
// In a step: T.2 lights row 2 of table T, T.2..4 rows 2 to 4, T.* every row, T.2.city one cell;
// "+" in front lights it in the match color, "!" in the failure color, "-" crosses the row out from this
// step on. After "->" come the rows (or ?cells) that appear in this step. A cell written "?text" stays
// hidden until a step names it after "->".
const RW = { char: 6.95, pad: 9, rowH: 24, headH: 26, nameH: 22, gapX: 64, gapY: 26, margin: 16, minW: 720, maxW: 1040 };
function renderRows(attrStr, spec, doc) {
  const a = Object.fromEntries([...attrStr.matchAll(/data-([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  if (!a.id || !a.title) throw new Error(`${doc.slug}: x-rows needs data-id and data-title`);
  const fail = (msg) => { throw new Error(`${doc.slug}: ${a.id}: ${msg}`); };
  const r1 = (v) => Number(v.toFixed(1));
  const tables = []; const byName = new Map(); let layout = null; const steps = []; let cur = null;
  for (const raw of spec.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').split('\n')) {
    const line = raw.trim();
    if (!line) { cur = null; continue; }
    let m;
    if ((m = line.match(/^(table|result)\s+([\w-]+)(?:\s+"([^"]*)")?\s*:\s*(.+)$/))) {
      cur = { name: m[2], title: m[3] === undefined ? m[2] : m[3], hidden: m[1] === 'result', cols: m[4].split('|').map((c) => c.trim()), rows: [] };
      if (byName.has(cur.name)) fail(`table "${cur.name}" is declared twice`);
      tables.push(cur); byName.set(cur.name, cur); continue;
    }
    if ((m = line.match(/^layout\s*:\s*(.+)$/))) { layout = m[1].split('|').map((col) => col.split('/').map((n) => n.trim()).filter(Boolean)); cur = null; continue; }
    if ((m = line.match(/^step\b\s*(.*)$/))) { steps.push(m[1]); cur = null; continue; }
    if (cur) {
      const cells = line.split('|').map((c) => c.trim());
      if (cells.length !== cur.cols.length) fail(`row "${line}" of ${cur.name} has ${cells.length} cells, expected ${cur.cols.length}`);
      cur.rows.push(cells.map((c) => (c.startsWith('?') ? { text: c.slice(1), hidden: true } : { text: c })));
      continue;
    }
    fail(`cannot read the line "${line}"`);
  }
  if (!tables.length || !steps.length) fail('needs at least one table and one step');
  if (!layout) layout = tables.map((t) => [t.name]);
  const placed = new Set(layout.flat());
  for (const n of placed) if (!byName.has(n)) fail(`layout names an unknown table "${n}"`);
  for (const t of tables) if (!placed.has(t.name)) fail(`table "${t.name}" is missing from layout`);

  // Geometry.
  for (const t of tables) {
    t.numeric = t.cols.map((_, i) => t.rows.length > 0 && t.rows.every((r) => /^(-?[\d,.]+%?|NULL|)$/.test(r[i].text)) && t.rows.some((r) => /\d/.test(r[i].text)));
    t.colW = t.cols.map((c, i) => Math.max(36, Math.ceil(Math.max(c.length, ...t.rows.map((r) => r[i].text.length)) * RW.char + RW.pad * 2)));
    t.w = t.colW.reduce((x, y) => x + y, 0);
    t.h = RW.headH + Math.max(1, t.rows.length) * RW.rowH;
  }
  const colW = layout.map((col) => Math.max(...col.map((n) => byName.get(n).w)));
  const colH = layout.map((col) => col.reduce((sum, n) => sum + RW.nameH + byName.get(n).h, 0) + RW.gapY * (col.length - 1));
  const inner = colW.reduce((x, y) => x + y, 0) + RW.gapX * (layout.length - 1);
  if (inner + RW.margin * 2 > RW.maxW) fail(`the tables are ${Math.round(inner)} units wide in total; the limit is ${RW.maxW - RW.margin * 2}. Use fewer or shorter columns, or stack tables with "layout: a / b | c"`);
  const W = Math.max(RW.minW, inner + RW.margin * 2);
  const H = Math.max(...colH) + RW.margin * 2;
  let x = (W - inner) / 2;
  layout.forEach((col, ci) => {
    let y = RW.margin;
    col.forEach((n) => { const t = byName.get(n); t.x = Math.round(x + (colW[ci] - t.w) / 2); t.y = y; t.col = ci; y += RW.nameH + t.h + RW.gapY; });
    x += colW[ci] + RW.gapX;
  });
  const top = (t) => t.y + RW.nameH;
  const rowY = (t, r) => top(t) + RW.headH + (r - 1) * RW.rowH;
  const colX = (t, c) => t.x + t.colW.slice(0, c).reduce((p, q) => p + q, 0);

  // Steps.
  function ref(token) {
    const m = token.match(/^([!+-]?)([\w-]+)\.(\*|\d+(?:\.\.\d+)?)(?:\.([\w-]+))?$/);
    if (!m) fail(`cannot read "${token}" in a step`);
    const t = byName.get(m[2]);
    if (!t) fail(`a step names an unknown table "${m[2]}"`);
    let from, to;
    if (m[3] === '*') { from = 1; to = t.rows.length; } else { [from, to] = m[3].split('..').map(Number); if (to === undefined) to = from; }
    if (from < 1 || to > t.rows.length || from > to) fail(`"${token}": ${t.name} has rows 1 to ${t.rows.length}`);
    let c = null;
    if (m[4] !== undefined) { c = /^\d+$/.test(m[4]) ? Number(m[4]) - 1 : t.cols.indexOf(m[4]); if (c < 0 || c >= t.cols.length) fail(`"${token}": ${t.name} has no column "${m[4]}"`); }
    return { flag: m[1], t, from, to, c };
  }
  const box = (r) => (r.c === null
    ? { x: r.t.x, y: rowY(r.t, r.from), w: r.t.w, h: (r.to - r.from + 1) * RW.rowH }
    : { x: colX(r.t, r.c), y: rowY(r.t, r.from), w: r.t.colW[r.c], h: (r.to - r.from + 1) * RW.rowH });
  const reveal = new Map();   // "table.row" or "table.row.col" -> step
  const hl = []; const dims = []; const edges = []; const items = [];
  steps.forEach((text, i) => {
    const k = i + 1;
    const [beforeState, state] = text.split('##').map((p) => p.trim());
    const [lhs, caption] = beforeState.split('||').map((p) => p.trim());
    if (!caption) fail(`step ${k} has no caption (write it after ||)`);
    const [srcPart, dstPart] = lhs.split('->').map((p) => p.trim());
    const srcs = srcPart ? srcPart.split(/\s+/).map(ref) : [];
    const dsts = dstPart ? dstPart.split(/\s+/).map(ref) : [];
    for (const r of srcs) {
      const b = box(r);
      if (r.flag === '-') { dims.push(`<g data-s="${k}"><rect class="rt-dim" x="${b.x + 1}" y="${b.y + 1}" width="${b.w - 2}" height="${b.h - 2}"/>${Array.from({ length: r.to - r.from + 1 }, (_, j) => `<path class="rt-strike" d="M${b.x + 6} ${b.y + j * RW.rowH + RW.rowH / 2}H${b.x + b.w - 6}"/>`).join('')}</g>`); hl.push(`<g data-s="${k}" data-e="${k}"><rect class="rt-hl fault" x="${b.x + 2}" y="${b.y + 2}" width="${b.w - 4}" height="${b.h - 4}" rx="3"/></g>`); continue; }
      const kind = r.flag === '!' ? 'fault' : r.flag === '+' ? 'store' : 'sig';
      hl.push(`<g data-s="${k}" data-e="${k}"><rect class="rt-hl ${kind}" x="${b.x + 2}" y="${b.y + 2}" width="${b.w - 4}" height="${b.h - 4}" rx="3"/></g>`);
    }
    for (const d of dsts) {
      if (d.flag) fail(`step ${k}: a row after -> cannot carry a ${d.flag} mark`);
      for (let r = d.from; r <= d.to; r += 1) {
        const key = d.c === null ? `${d.t.name}.${r}` : `${d.t.name}.${r}.${d.c}`;
        if (reveal.has(key)) fail(`step ${k}: ${key} already appeared in step ${reveal.get(key)}`);
        if (d.c === null && !d.t.hidden) fail(`step ${k}: ${d.t.name} is a "table", so its rows are always visible; declare it with "result" to make rows appear`);
        if (d.c !== null && !d.t.rows[r - 1][d.c].hidden) fail(`step ${k}: cell ${key} is not hidden; write it as ?text to make it appear`);
        reveal.set(key, k);
      }
      const b = box(d);
      hl.push(`<g data-s="${k}" data-e="${k}"><rect class="rt-hl store" x="${b.x + 2}" y="${b.y + 2}" width="${b.w - 4}" height="${b.h - 4}" rx="3"/></g>`);
      // Connect the rows that were read to the row that appears. Sources in farther columns pass
      // through the nearer ones (orders -> customers -> result), so no line crosses a table.
      const live = srcs.filter((r) => r.flag !== '!' && r.flag !== '-' && r.t.col !== d.t.col);
      const side = live.every((r) => r.t.col < d.t.col) ? 1 : live.every((r) => r.t.col > d.t.col) ? -1 : 0;
      const link = (from, toBox, toCol, kind) => {
        const sb = box(from); const sy = sb.y + sb.h / 2; const ey = toBox.y + toBox.h / 2;
        const right = from.t.col < toCol;
        const sx = right ? from.t.x + from.t.w : from.t.x;
        const ex = right ? toBox.x - 2 : toBox.x + toBox.w + 2;
        const bend = (ex - sx) / 2;
        edges.push(`<g data-s="${k}" data-e="${k}"><path class="e ${kind}" d="M${r1(sx)} ${r1(sy)}C${r1(sx + bend)} ${r1(sy)} ${r1(ex - bend)} ${r1(ey)} ${r1(ex)} ${r1(ey)}"/></g>`);
      };
      if (side === 0) live.slice(0, 3).forEach((r) => link(r, b, d.t.col, r.flag === '+' ? 'store' : 'sig'));
      else {
        const cols = [...new Set(live.map((r) => r.t.col))].sort((p, q) => (p - q) * side);
        cols.forEach((c, ci) => {
          const nextCol = cols[ci + 1];
          const targets = nextCol === undefined ? [{ bx: b, col: d.t.col }] : live.filter((r) => r.t.col === nextCol).slice(0, 2).map((r) => ({ bx: { x: r.t.x, y: box(r).y, w: r.t.w, h: box(r).h }, col: nextCol }));
          live.filter((r) => r.t.col === c).slice(0, 3).forEach((r) => targets.forEach((t) => link(r, t.bx, t.col, nextCol === undefined ? 'store' : 'sig')));
        });
      }
    }
    items.push(`  <li data-msg="none"${state ? ` data-state="${escAttr(state)}"` : ''}>${caption}</li>`);
  });

  const frames = []; const texts = [];
  for (const t of tables) {
    const ty = top(t);
    if (t.title) texts.push(`<text class="tb rt-name" x="${t.x + 2}" y="${t.y + 14}">${esc(t.title)}</text>`);
    frames.push(`<rect class="n rt${t.hidden ? ' rt-res' : ''}" x="${t.x}" y="${ty}" width="${t.w}" height="${t.h}" rx="5"/>`);
    frames.push(`<path class="rt-hd${t.hidden ? ' rt-res' : ''}" d="M${t.x} ${ty + RW.headH}V${ty + 5}Q${t.x} ${ty} ${t.x + 5} ${ty}H${t.x + t.w - 5}Q${t.x + t.w} ${ty} ${t.x + t.w} ${ty + 5}V${ty + RW.headH}Z"/>`);
    for (let r = 1; r < Math.max(1, t.rows.length); r += 1) frames.push(`<path class="rt-line" d="M${t.x + 1} ${rowY(t, r) + RW.rowH}H${t.x + t.w - 1}"/>`);
    t.cols.forEach((c, i) => {
      const cx = colX(t, i);
      texts.push(t.numeric[i] ? `<text class="rt-th end" x="${cx + t.colW[i] - RW.pad}" y="${ty + 17}">${esc(c)}</text>` : `<text class="rt-th" x="${cx + RW.pad}" y="${ty + 17}">${esc(c)}</text>`);
    });
    t.rows.forEach((row, ri) => {
      const cells = row.map((cell, i) => {
        const cx = colX(t, i); const y = rowY(t, ri + 1) + 16;
        const cls = `rt-td${cell.text === 'NULL' ? ' rt-null' : ''}${t.numeric[i] ? ' end' : ''}`;
        const tx = t.numeric[i] ? cx + t.colW[i] - RW.pad : cx + RW.pad;
        const el = `<text class="${cls}" x="${tx}" y="${y}">${esc(cell.text)}</text>`;
        if (!cell.hidden) return el;
        const at = reveal.get(`${t.name}.${ri + 1}.${i}`);
        if (!at) fail(`hidden cell ${t.name}.${ri + 1}.${t.cols[i]} never appears; name it after -> in a step`);
        return `<g data-s="${at}" class="hide">${el}</g>`;
      }).join('');
      if (!t.hidden) { texts.push(cells); return; }
      const at = reveal.get(`${t.name}.${ri + 1}`);
      if (!at) fail(`row ${ri + 1} of result "${t.name}" never appears; name it after -> in a step`);
      texts.push(`<g data-s="${at}" class="hide">${cells}</g>`);
    });
  }
  const tid = `${a.id}-t`, did = `${a.id}-d`;
  const descText = `${tables.map((t) => `${t.hidden ? 'Result table' : 'Table'} ${t.title || t.name} with columns ${t.cols.join(', ')} and ${plural(t.rows.length, 'row')}`).join('. ')}. ${plural(steps.length, 'step')} show how rows are read and where they go; the steps are listed after the figure.`;
  return `<figure class="fig wide rowflow" id="${a.id}">
<div class="frame">
<svg class="dg" viewBox="0 0 ${Math.round(W)} ${Math.round(H)}" role="group" aria-labelledby="${tid} ${did}"${W > 760 ? ` style="--min:${Math.round(W / 17)}rem"` : ''}>
<title id="${tid}">${esc(a.title)}</title>
<desc id="${did}">${esc(descText)}</desc>
${frames.join('\n')}
${hl.join('\n')}
${texts.join('\n')}
${dims.join('\n')}
${edges.join('\n')}
</svg>
</div>
<ol class="steps">
${items.join('\n')}
</ol>
<figcaption>${a.caption || esc(a.title) + '.'}</figcaption>
</figure>`;
}

// ---------------------------------------------------------------- body pipeline

function renderBody(doc, body) {
  const stash = [];
  let runCount = 0;
  const keep = (html) => `\u0000${stash.push(html) - 1}\u0000`;

  // 0. Sequence diagrams written in the short x-seq form become playable figures.
  if (kit.xSeq !== false) body = body.replace(/<script type="text\/x-seq"([^>]*)>([\s\S]*?)<\/script>/g, (_, attrs, spec) => renderSeq(attrs, spec, doc));
  if (HAS_RESULTS) body = body.replace(/<script type="text\/x-rows"([^>]*)>([\s\S]*?)<\/script>/g, (_, attrs, spec) => renderRows(attrs, spec, doc));
  // Multiple-choice questions: mark the right option so that print shows it; check the markup.
  body = body.replace(/(<div class="mcq[^"]*" data-qid="([^"]+)" data-answer="(\w)">)([\s\S]*?<\/ol>)/g, (_, head, qid, ans, inner) => {
    let found = 0;
    inner = inner.replace(new RegExp(`<li data-key="${ans}">`), () => { found += 1; return `<li data-key="${ans}" data-correct>`; });
    if (!found) throw new Error(`${doc.slug}: question ${qid} has no option "${ans}"`);
    if (mcqIds.has(qid)) throw new Error(`${doc.slug}: question id ${qid} is used twice`);
    mcqIds.add(qid);
    return head + inner;
  });

  // 1. Code blocks: <pre data-lang="ts" data-title="optional">raw code</pre>.
  // System Design's authoring form only knew data-title; kit.codeAttrs=false
  // reproduces that older pipeline exactly (no badges, no entity decoding).
  if (kit.codeAttrs === false) {
    body = body.replace(/<pre data-lang="([\w-]+)"(?: data-title="([^"]*)")?>([\s\S]*?)<\/pre>/g, (_, lang, title, code) => {
      const src = dedent(code);
      const html = lang === 'ts' || lang === 'js' ? highlightTs(src) : lang === 'sql' ? highlightSql(src) : highlightPlain(src, lang);
      const langName = LANG_NAMES[lang] || '';
      // UI2: add the shared .zi-code wrapper/head and a Copy button in the
      // markup. The legacy .code/.code-head/.copy-btn hooks stay on the same
      // elements: sqlbox.js and the chapter widgets query them.
      const head = `<div class="code-head zi-code-head"><span class="code-title">${title ? esc(title) : ''}</span>${langName ? `<span class="code-lang">${langName}</span>` : ''}<button type="button" class="zi-code-copy copy-btn">Copy</button></div>`;
      return keep(`<div class="code zi-code" data-lang="${lang}" data-code-group>${head}<pre><code>${html}</code></pre></div>`);
    });
  } else {
  body = body.replace(/<pre data-lang="([\w-]+)"((?:\s+data-[\w-]+="[^"]*")*)>([\s\S]*?)<\/pre>/g, (_, lang, attrs, code) => {
    const a = Object.fromEntries([...attrs.matchAll(/data-([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const title = a.title || '';
    const kind = a.kind || '';
    if (kind && !CODE_KINDS[kind]) throw new Error(`${doc.slug}: unknown code kind "${kind}"`);
    const src = dedent(kit.decodeCodeEntities ? code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : code);
    const html = lang === 'ts' || lang === 'js' || (kit.langNamesFull && (lang === 'mongo' || lang === 'json')) ? highlightTs(src)
      : lang === 'sql' ? highlightSql(src)
      : (kit.highlightHttp !== false && lang === 'http') ? highlightHttp(src)
      : (kit.highlightRedis && lang === 'redis') ? highlightRedis(src)
      : highlightPlain(src, lang);
    const marked = kit.markLines === false ? html : markLines(html);
    const langName = LANG_NAMES[lang] || '';
    const badge = kind ? `<span class="code-kind k-${kind}">${CODE_KINDS[kind]}</span>` : '';
    const head = `<div class="code-head zi-code-head">${badge}<span class="code-title">${title ? esc(title) : ''}</span>${langName ? `<span class="code-lang">${langName}</span>` : ''}<button type="button" class="zi-code-copy copy-btn">Copy</button></div>`;
    if (a.run !== undefined && HAS_RESULTS) {
      if (lang !== 'sql') throw new Error(`${doc.slug}: data-run is for SQL blocks only`);
      const db = a.run || 'shop';
      const store = resultsFor(doc.slug);
      const n = store.next; store.next += 1;
      const saved = store.list[n];
      if (!saved || saved.hash !== blockHash(db, a.reset !== undefined, src)) throw new Error(`${doc.slug}: the saved result of runnable SQL block ${n + 1} is missing or out of date. Run: node tools/results.mjs ${doc.slug}`);
      if ((saved.result.kind === 'error') !== (a.expect === 'error')) throw new Error(`${doc.slug}: runnable SQL block ${n + 1} ${saved.result.kind === 'error' ? 'fails (' + saved.result.message.split('\n')[0] + '); add data-expect="error" if that is the point' : 'was expected to fail but runs'}`);
      const result = a.show === 'none' ? '' : renderResult(saved.result, Number(a.max) || 12);
      runCount += 1;
      return keep(`<div class="code sqlrun zi-code${kind ? ` kind-${kind}` : ''}" data-lang="sql" data-run="${db}"${a.reset !== undefined ? ' data-reset' : ''}${WRITES_RE.test(src.replace(/--[^\n]*/g, '')) ? ' data-writes' : ''}${a.show === 'none' ? ' data-show="none"' : ''} data-max="${Number(a.max) || 12}" data-code-group>${head}<pre><code>${marked}</code></pre>${result}</div>`);
    }
    return keep(`<div class="code zi-code${kind ? ` kind-${kind}` : ''}" data-lang="${lang}" data-code-group>${head}<pre><code>${marked}</code></pre></div>`);
  });
  }

  // 2. Figures: number them and remember ids for <x-fig> references.
  const figs = new Map();
  let figCount = 0;
  let firstFig = '';
  let stepFigs = 0;
  const figList = [];
  body = body.replace(/<figure class="([^"]*\bfig\b[^"]*)" id="([^"]+)">([\s\S]*?)<figcaption>([\s\S]*?)<\/figcaption>\s*<\/figure>/g, (_, cls, id, inner, cap) => {
    figCount += 1;
    const label = doc.number ? `Figure ${doc.number}.${figCount}` : `Figure ${figCount}`;
    figs.set(id, label);
    if (!firstFig) firstFig = id;
    const chart = /class="(grid|line|dot|bar)[ "]/.test(inner) ? ' chart' : '';
    const steps = /<ol class="steps"/.test(inner);
    if (steps) stepFigs += 1;
    figList.push({ id, label, title: plain((inner.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || ''), steps, tips: /data-tip="/.test(inner) });
    return `<figure class="${cls}${chart}" id="${id}"${steps ? ' data-player' : ''}>${inner}<figcaption><b>${label}.</b> ${cap.trim()}</figcaption></figure>`;
  });
  body = body.replace(/<x-fig to="([^"]+)"><\/x-fig>/g, (_, id) => {
    if (!figs.has(id)) throw new Error(`${doc.slug}: unknown figure "${id}"`);
    return `<a class="figref" href="#${id}">${figs.get(id)}</a>`;
  });

  // 3. Cross references: <x-ref to="slug">optional text</x-ref>
  body = body.replace(/<x-ref to="([^"#]+)(#[^"]+)?">([\s\S]*?)<\/x-ref>/g, (_, slug, hash, text) => {
    const target = bySlug.get(slug);
    if (!target) throw new Error(`${doc.slug}: unknown reference "${slug}"`);
    const name = target.isPage ? target.title : `Chapter ${target.number}, <i>${esc(target.title)}</i>`;
    const label = text.trim() || name;
    if (target.isPage || target.written) return `<a class="xref" href="${target.url}${hash || ''}">${label}</a>`;
    const where = text.trim() ? ` (Chapter ${target.number}, not yet published)` : ' (not yet published)';
    return `<span class="xref planned">${label}${where}</span>`;
  });

  // Short forms: <x-num to="slug"></x-num> gives "12", <x-ch to="slug"></x-ch> gives "Chapter 12".
  body = body.replace(/<x-(num|ch) to="([^"]+)"><\/x-\1>/g, (_, kind, slug) => {
    const target = bySlug.get(slug);
    if (!target || target.isPage) throw new Error(`${doc.slug}: unknown chapter "${slug}"`);
    const label = kind === 'num' ? String(target.number) : `Chapter ${target.number}`;
    return target.written
      ? `<a class="xref" href="${target.url}" title="${escAttr(target.title)}">${label}</a>`
      : `<span class="xref planned" title="${escAttr(target.title)} (not yet published)">${label}</span>`;
  });

  // 4. Tables scroll on small screens.
  body = body.replace(/<table([^>]*)>/g, '<div class="table-wrap"><table$1>').replace(/<\/table>/g, '</table></div>');

  // 5. Headings: ids, anchors and the section list.
  const sections = [];
  const used = new Set();
  body = body.replace(/<h([23])(?: id="([^"]+)")?>([\s\S]*?)<\/h\1>/g, (_, level, id, text) => {
    let hid = id || slugify(text);
    while (used.has(hid)) hid += '-2';
    used.add(hid);
    if (level === '2') sections.push({ id: hid, text: stripTags(text) });
    return `<h${level} id="${hid}">${text.trim()} <a class="anchor" href="#${hid}" aria-label="Link to this section">#</a></h${level}>`;
  });

  // 6. Defined terms get an anchor and are collected for the glossary and the search.
  const usedTerm = new Set();
  body = body.replace(/<dfn>([\s\S]*?)<\/dfn>/g, (m, inner, offset, whole) => {
    const name = plain(inner);
    let id = `term-${slugify(inner)}`;
    while (usedTerm.has(id) || used.has(id)) id += '-2';
    usedTerm.add(id);
    if (doc.number) terms.push({ name, id, doc, def: sentenceAround(whole, offset, m.length) });
    return `<dfn id="${id}">${inner}</dfn>`;
  });

  // 7. Calculators get an id so the page can link to them.
  let calcCount = 0;
  let firstCalc = '';
  body = body.replace(/<div class="(widget[^"]*)" data-widget="([\w-]+)">/g, (_, cls, name) => {
    calcCount += 1;
    const id = `calc-${name}${calcCount > 1 && body.split(`data-widget="${name}"`).length > 2 ? `-${calcCount}` : ''}`;
    if (!firstCalc) firstCalc = id;
    return `<div class="${cls}" data-widget="${name}" id="${id}">`;
  });
  // A calculator's drawing gets a frame of its own, so that it can scroll sideways on a narrow screen.
  body = body.split('<div class="widget').map((chunk, i) => {
    if (i === 0) return chunk;
    const end = chunk.indexOf('<p class="verdict"');
    const at = chunk.indexOf('<svg class="dg"');
    if (at < 0 || (end > -1 && at > end)) return chunk;
    const close = chunk.indexOf('</svg>', at) + 6;
    return chunk.slice(0, at) + '<div class="draw">' + chunk.slice(at, close) + '</div>' + chunk.slice(close);
  }).join('<div class="widget');

  body = body.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[Number(i)]);

  // 8. Reading time per section, for the "on this page" trace.
  const marks = [...body.matchAll(/<h2 id="([^"]+)">/g)];
  sections.forEach((s, i) => {
    const from = i === 0 ? 0 : marks[i].index;
    const to = i + 1 < marks.length ? marks[i + 1].index : body.length;
    s.words = wordsOf(body.slice(from, to));
  });
  const quiz = body.match(/<section class="quiz">[\s\S]*?<\/section>/);
  const questions = quiz ? (quiz[0].match(/<details/g) || []).length : 0;
  const quizId = quiz ? (quiz[0].match(/<h2 id="([^"]+)"/) || [])[1] : '';

  // 9. Authored asides stay where they are; only the collected page went away.
  let mineCount = 0;
  body = body.replace(NOTE_RE, (_, inner) => {
    mineCount += 1;
    return `<aside class="mine" id="note-${mineCount}">${inner.trim()}</aside>`;
  });
  const words = wordsOf(body);
  // A4·8: promote SD's authored h4s to h3 AFTER the word-count and anchor
  // passes, so the heading level changes but no words, ids or reading times do.
  if (BOOK_SLUG === 'system-design') {
    body = body.replace(/<h4(\s[^>]*)?>/g, '<h3$1>').replace(/<\/h4>/g, '</h3>');
  }
  return { html: body, sections, minutes: Math.max(1, Math.round(words / 220)), words, figCount, figList, firstFig, stepFigs, calcCount, firstCalc, questions, quizId, runCount };
}

// ---------------------------------------------------------------- shared chrome

const MARKERS = `<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
${['ink', 'sig', 'store', 'async', 'fault'].map((c) => `<marker id="ah-${c}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="ah ah-${c}" d="M0 0 10 5 0 10z"/></marker>`).join('\n')}
<marker id="uml-tri" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto"><path class="um um-hollow" d="M1.5 1.5 13 7 1.5 12.5z"/></marker>
<marker id="uml-open" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto"><path class="um um-open" d="M2 1.5 11 6 2 10.5"/></marker>
<marker id="uml-dia" viewBox="0 0 18 12" refX="1" refY="6" markerWidth="18" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto"><path class="um um-solid" d="M1 6 9 1.5 17 6 9 10.5z"/></marker>
<marker id="uml-dia-o" viewBox="0 0 18 12" refX="1" refY="6" markerWidth="18" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto"><path class="um um-hollow" d="M1 6 9 1.5 17 6 9 10.5z"/></marker>
</defs></svg>`;

// Marker references must live in the document itself, not in the external stylesheet.
const MARKER_CSS = `<style>
.dg .e{marker-end:url(#ah-ink)}.dg .e.sig{marker-end:url(#ah-sig)}.dg .e.store{marker-end:url(#ah-store)}
.dg .e.async{marker-end:url(#ah-async)}.dg .e.fault{marker-end:url(#ah-fault)}
.dg .e.inherit,.dg .e.implements{marker-end:url(#uml-tri)}.dg .e.assoc,.dg .e.uses{marker-end:url(#uml-open)}
.dg .e.owns{marker-start:url(#uml-dia);marker-end:none}.dg .e.has{marker-start:url(#uml-dia-o);marker-end:none}.dg .e.owns.assoc,.dg .e.has.assoc{marker-end:url(#uml-open)}
.dg .e.both{marker-start:url(#ah-ink)}.dg .e.sig.both{marker-start:url(#ah-sig)}.dg .e.store.both{marker-start:url(#ah-store)}.dg .e.async.both{marker-start:url(#ah-async)}.dg .e.fault.both{marker-start:url(#ah-fault)}
.dg .e.none{marker-end:none}
</style>`;

// NAV6 R1/I5: the one start-up snippet, byte-for-byte from shared/SHELL.md
// §Theme. It runs before CSS paints and reads only book-theme; there is no
// legacy `theme` key writer left to migrate, and no book sets a default choice.
const THEME_BOOT = `<script>(function(){var d=document.documentElement,t=null,m=/[?&]theme=(light|dark)(?:&|$)/.exec(location.search);if(d.getAttribute('data-theme-url')==='1'&&m)t=m[1];if(t!=='light'&&t!=='dark'){try{t=localStorage.getItem('book-theme')}catch(e){}}if(t!=='light'&&t!=='dark'&&d.getAttribute('data-theme-store')==='aieb'){try{var s=JSON.parse(localStorage.getItem('aieb:v1')||'{}');if(s&&(s.theme==='light'||s.theme==='dark')){t=s.theme;try{localStorage.setItem('book-theme',t)}catch(e){}}}catch(e){}}if(t==='light'||t==='dark')d.setAttribute('data-theme',t)})();</script>`;

const ICON = {
  logo: kit.logo || '<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2.4"/><path d="M4 10h16"/><path d="M10 10v9" opacity=".75"/></svg>',
  menu: '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5.5h14M3 10h14M3 14.5h9"/></svg>',
  search: '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/></svg>',
  theme: '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3 4.3 4.3 0 0 0 13 9.5z"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  prev: '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 2l-4 4 4 4"/></svg>',
  next: '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 2l4 4-4 4"/></svg>',
};

// NAV3 top bar A. 0i always goes to the site home (../ from a book page) and
// the book name always goes to this book's home. The five books moved from the
// old "Projects ▾" switcher into the site drawer; see CONTRACTS §2.
const BOOK_TITLE = config.title;
const SHORT_NAMES = {
  'ai-engineering': 'AI Engineering',
  'system-design': 'System Design',
  'sql-and-nosql': 'SQL and NoSQL',
  'authentication-and-security': 'Behind the Login',
  'url-to-pixels': 'URL to Pixels',
};
const BOOK_SHORT = kit.shortTitle || SHORT_NAMES[BOOK_SLUG] || BOOK_TITLE.split(' ').slice(-1)[0];
const SEARCH_PLACEHOLDER = `Search ${BOOK_SHORT}…`;

// NAV3 round 2 §A: the drawer shows the tile, the book name and counts only.
// The kind words ("static book", "node book", "page") are gone. Counts come
// from the same sources as the home shelf and fixed at the published values so
// every book prints the same five rows (a shared kit must not use its own count).
const DRAWER_BOOKS = [
  ['ai-engineering', 'AI Engineering', '43 chapters · 9 projects'],
  ['system-design', 'System Design', '110 chapters'],
  ['sql-and-nosql', 'SQL and NoSQL', '17 chapters'],
  ['authentication-and-security', 'Behind the Login', '42 chapters'],
  ['url-to-pixels', 'URL to Pixels', '24 stages'],
];

// NAV3 round 2 §B/§C: one "This book" list, the same names and order in every
// book, emitted twice — in the drawer and at the top of the lesson tree.
const BOOK_LINKS = [
  ['overview', 'Overview', 'index.html'],
  ['contents', 'Contents', 'index.html#contents'],
  ['howto', 'How to read this book', 'about.html'],
  ['glossary', 'Glossary', 'glossary.html'],
];
// R4: "Map" is the book map on the home page, not the hld-maps chapter.
// The section that holds #map-h carries id="map" on index.html.
if (BOOK_SLUG === 'system-design') BOOK_LINKS.push(['map', 'Map', 'index.html#map']);
if (BOOK_SLUG === 'sql-and-nosql' || BOOK_SLUG === 'authentication-and-security') {
  BOOK_LINKS.push(['practice', 'Practice', 'practice.html']);
}

// SHELL v2: one .zi-booklinks group per copy; shared/zi.js owns the single
// current item (R16), so the generator emits no aria-current here.
function bookLinks(inDrawer = false) {
  const rows = BOOK_LINKS.map(([ico, label, href]) =>
    `  <li><a href="${href}"><span class="zi-booklinks-ico" data-ico="${ico}" aria-hidden="true"></span><span>${esc(label)}</span></a></li>`).join('\n');
  // S2: the drawer copy gets its own landmark name while the visible label
  // stays "This book" and the tree copy keeps aria-label="This book".
  return `<nav class="zi-booklinks" aria-label="${inDrawer ? 'Book menu' : 'This book'}"><p class="zi-booklinks-label">This book</p><ul>
${rows}
</ul></nav>`;
}

// SHELL v3: the one full contents tree lives in the ☰ drawer. Every chapter
// of every part is listed (nothing truncated); part rows put the name on line 1
// and the numeral and chapter count on a small line 2. R1/D2: every part starts
// collapsed except the one holding the current chapter; zi.js no longer keeps
// any open/closed memory, so each page load starts from this markup. O5: the
// "Part overview" row is a small muted link, not another chapter row.
function sideToc(current) {
  const parts = outline.parts.map((part) => {
    const items = part.chapters.map((ch) => {
      if (!ch.written) return `    <li class="planned">${ch.number} · ${esc(ch.title)} <small>soon</small></li>`;
      const here = current && current.slug === ch.slug ? ' aria-current="page"' : '';
      return `    <li><a href="${ch.url}"${here}>${ch.number} · ${esc(ch.title)}</a></li>`;
    }).join('\n');
    const count = part.chapters.filter((c) => c.written).length;
    const open = current && current.part && current.part.id === part.id ? ' open' : '';
    // Same structure as the AI book: the part name and count sit in the
    // <summary> (no link inside it, so the disclosure stays keyboard-toggleable);
    // the part's place on the home page is the first row of the group.
    return `  <details class="zi-side-part" data-part="${escAttr(part.id)}"${open}>
    <summary><span class="zi-side-part-name">${esc(part.title)}</span><span class="zi-side-part-meta">Part ${esc(part.roman)} · ${count} chapter${count === 1 ? '' : 's'}</span></summary>
    <ol>
    <li><a class="zi-side-overview" href="index.html#part-${escAttr(part.id)}">Part overview</a></li>
${items}
    </ol>
  </details>`;
  }).join('\n');
  return `<nav class="zi-side-toc" aria-label="Contents">
  <h2 class="zi-side-toc-label">Contents</h2>
${parts}
</nav>`;
}

// The kbd chip is inside the button, so WCAG 2.5.3 needs it in the accessible
// name. aria-labelledby names both the placeholder and the chip, which also
// stays correct when shared/zi.js switches the chip to ⌘K on a Mac.
// R3/O7: the identical bar in every book — ☰ · 0i / short name · search ·
// theme. No book-specific bar classes and no extra bar buttons. The theme
// control carries both marked SVGs; zi.js shows the icon of the theme it would
// switch to and owns the label, pressed state and persistence.
const THEME_ICONS = `<svg data-zi-theme-icon="moon" viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3 4.3 4.3 0 0 0 13 9.5z"/></svg><svg data-zi-theme-icon="sun" viewBox="0 0 20 20" width="19" height="19" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="4"/><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M16 4l-1.4 1.4M5.4 14.6 4 16"/></svg>`;
function topBar() {
  return `<header class="zi-bar" data-zi-bar>
  <button class="zi-iconbtn zi-bar-menu" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="zi-drawer" data-zi-drawer-open>${ICON.menu}</button>
  <a class="zi-brand" href="../" aria-label="0i — Zero Index, home"><span class="zi-mark" aria-hidden="true">0i</span></a>
  <span class="zi-bar-sep" aria-hidden="true">/</span>
  <a class="zi-bar-book" href="index.html" aria-label="${escAttr(`${BOOK_SHORT} — home`)}"><span class="book-full">${esc(BOOK_SHORT)}</span></a>
  <button class="zi-bar-search" type="button" data-zi-search aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K /" aria-label="${escAttr(SEARCH_PLACEHOLDER)}" aria-labelledby="zi-search-label zi-search-key">${ICON.search}<span class="zi-bar-search-text" id="zi-search-label">${esc(SEARCH_PLACEHOLDER)}</span><kbd class="zi-kbd" id="zi-search-key" data-zi-kbd>Ctrl K</kbd></button>
  <div class="zi-bar-actions">
    <button type="button" class="zi-iconbtn theme-toggle" data-zi-theme-toggle aria-label="Switch to dark theme" aria-pressed="false">${THEME_ICONS}</button>
  </div>
</header>`;
}

// SHELL v3: the ☰ menu is the only navigation panel at every width. It holds
// the five books, the styled separator (R6), the book head with its 0i mark,
// "This book", the full contents tree and — on chapter pages only — the
// "You are on n / N" strip. zi.js wraps everything except the head and the
// position strip into one scroll row and reveals the current chapter on open.
function siteDrawer(current) {
  const pos = current && current.number
    ? `<p class="zi-side-pos">You are on <b>${current.number}</b> / ${written.length}</p>` : '';
  return `<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden>
  <div class="zi-drawer-head"><span class="zi-drawer-title">Menu</span><button class="zi-iconbtn" type="button" aria-label="Close menu" data-zi-drawer-close>${ICON.close}</button></div>
  <p class="zi-drawer-label">Five books</p>
  <ul class="zi-drawer-books">
${DRAWER_BOOKS.map(([slug, title, count]) => `    <li><a href="../${slug}/index.html"${slug === BOOK_SLUG ? ' aria-current="page"' : ''} data-book="${slug}"><span class="zi-mark" aria-hidden="true">0i</span><span><b>${esc(title)}</b><small>${count}</small></span></a></li>`).join('\n')}
  </ul>
  <hr class="zi-menu-sep" aria-hidden="true">
  <div class="zi-side-head"><span class="zi-side-mark" aria-hidden="true">0i</span><b class="zi-side-name">${esc(BOOK_SHORT)}</b><span class="zi-side-count">${written.length} chapters</span></div>
  ${bookLinks(true)}
  ${sideToc(current)}
  ${pos}
  <p class="zi-drawer-note">0i always opens the site home. The book name opens this book's home.</p>
</nav>`;
}
// SHELL v2 §7: one brand line, one tagline, one facts line. No link chips and
// no footer "Back to top" anchor (PLAN-4 §8); the floating button is owned by
// shared/zi.js. The destinations from the old link row live in the bar and the
// "This book" list, so no link target is lost.
function siteFooter() {
  const brand = config.factsChecked || 'November 2026';
  return `<footer class="zi-foot">
  <div class="zi-foot-top">
    <p class="zi-foot-brand">0i / ${esc(BOOK_SHORT)} · ${esc(brand)} edition</p>
    <p class="zi-foot-tagline">${esc(config.subtitle)}</p>
  </div>
  <p class="zi-foot-facts">Facts last checked ${esc(brand)} · <a href="about.html#sources">Sources and acknowledgements</a>${config.author ? ` · © ${esc(config.author)}` : ' · © 2026 Zero Index'}</p>
</footer>`;
}

function page({ title, description, url, bodyClass, current, main, extraHead = '', tail = '' }) {
  const fullTitle = title ? `${title} | ${config.title}` : `${config.title}: ${config.subtitle}`;
  const canonical = siteUrl ? `<link rel="canonical" href="${siteUrl}/${url === 'index.html' ? '' : url}">` : '';
  const og = [
    ['og:title', title || config.title],
    ['og:description', description],
    ['og:type', title ? 'article' : 'book'],
    ['og:site_name', config.title],
    ...(siteUrl ? [['og:url', `${siteUrl}/${url === 'index.html' ? '' : url}`]] : []),
  ].map(([p, c]) => `<meta property="${p}" content="${escAttr(c)}">`).join('\n');
  const author = config.author ? `<meta name="author" content="${escAttr(config.author)}">` : '';
  return `<!doctype html>
<html lang="${config.language || 'en'}" data-book="${escAttr(BOOK_SLUG)}" data-store="${kit.storePrefix || 'rd'}" data-zi-book="${escAttr(BOOK_SLUG)}" data-zi-root="../">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${THEME_BOOT}
<title>${esc(fullTitle)}</title>
<meta name="description" content="${escAttr(description)}">
${author}
${canonical}
${og}
<meta name="twitter:card" content="summary">
${sharedHead}
<link rel="stylesheet" href="assets/book.css">
${(kit.styles || []).map((f) => `<link rel="stylesheet" href="assets/${f}">`).join('\n')}
${MARKER_CSS}
<noscript><style>[data-zi-theme-toggle],[data-zi-drawer-open]{display:none!important}.is-chapter .zi-brand{display:flex!important}</style></noscript>
${extraHead}
</head>
<body class="${bodyClass || ''}">
<a class="skip zi-skip" href="#main">Skip to content</a>
${MARKERS}
${topBar()}
${siteDrawer(current)}
<main class="zi-main" id="main" tabindex="-1">
${main}
</main>
${siteFooter()}
<!-- NAV3: the old in-book palette is gone; shared/search/palette.js binds [data-zi-search].
     search-index.js is still generated because the one-search index builder reads it,
     but pages load only the small chapters-only xref index. -->
<script src="assets/xref-index.js" defer></script>
<script src="assets/book.js" defer></script>
<script src="assets/figures.js" defer></script>
${(kit.scripts || []).filter((f) => f !== 'calculators.js' || /data-widget="/.test(main))
  .map((f) => `<script src="assets/${f}" defer></script>`).join('\n')}
${tail}
</body>
</html>
`;
}


function chapterPage(ch, index) {
  const { meta, body } = readSource(ch.file);
  const r = renderBody(ch, body);
  ch.sections = r.sections;
  ch.minutes = r.minutes;
  ch.words = r.words;
  ch.stepFigs = r.stepFigs;
  ch.figList = r.figList;
  ch.figCount = r.figCount;
  ch.runCount = r.runCount;
  ch.description = meta.description || ch.summary;
  const prev = written[index - 1];
  const next = written[index + 1];
  const upcoming = chapters.find((c) => c.number > ch.number && !c.written);
  // SHELL v2 §6: identical previous/next cards in every book (O10).
  const nextHtml = next
    ? `<a class="zi-pager-card" href="${next.url}" rel="next"><span>Next</span><b>${next.number} · ${esc(next.title)}</b></a>`
    : (upcoming ? `<div class="zi-pager-card muted"><span>Next, not yet published</span><b>${upcoming.number} · ${esc(upcoming.title)}</b></div>` : '<span></span>');
  const prevHtml = prev
    ? `<a class="zi-pager-card" href="${prev.url}" rel="prev"><span>Previous</span><b>${prev.number} · ${esc(prev.title)}</b></a>`
    : `<a class="zi-pager-card" href="index.html" rel="prev"><span>Back to</span><b>${esc(kit.contentsLabel || 'Contents and map')}</b></a>`;

  // SHELL v2 §4: short factual chips. The right column's counts move here;
  // there is no minutes-left countdown and no per-section progress bar (D4).
  // O4: the counts are chips, not extra On-this-page links. The chips that name
  // a first target carry the same href the old count links had, so no link
  // target is lost. Order (O6): section, level, reading time, checked date, counts.
  const chips = [
    `<span class="pill zi-chip is-book">${esc(ch.part.title)}</span>`,
    stageChip(meta),
    `<span class="pill zi-chip"><b>${r.minutes}</b> min read</span>`,
    `<span class="pill zi-chip">Checked ${esc(meta.checked || config.factsChecked)}</span>`,
    r.figCount ? `<a class="pill zi-chip" href="#${r.firstFig}"><b>${r.figCount}</b> figure${r.figCount === 1 ? '' : 's'}${r.stepFigs ? `, ${r.stepFigs} you can play` : ''}</a>` : '',
    r.calcCount ? `<a class="pill zi-chip" href="#${r.firstCalc}"><b>${r.calcCount}</b> calculator${r.calcCount === 1 ? '' : 's'}</a>` : '',
    r.runCount ? `<span class="pill zi-chip"><b>${r.runCount}</b> quer${r.runCount === 1 ? 'y' : 'ies'} you can run</span>` : '',
    r.questions ? `${r.quizId ? `<a class="pill zi-chip" href="#${r.quizId}">` : '<span class="pill zi-chip">'}<b>${r.questions}</b> question${r.questions === 1 ? '' : 's'}<span id="rail-quiz"></span>${r.quizId ? '</a>' : '</span>'}` : '',
  ].filter(Boolean).join('');

  // SHELL v2 §5: one compact On this page box in the main column. Every link
  // from the old right-hand rail is kept; only its meter/readout is dropped.
  // O4: "On this page" lists sections only. The figure/calculator/question
  // counts moved to the chips above, carrying their original anchor targets.
  const sectionLinks = r.sections.map((s) => `    <li><a href="#${s.id}">${esc(s.text)}</a></li>`).join('\n');
  const onpage = r.sections.length
    ? `<nav class="zi-onpage" aria-label="On this page">
  <h2>On this page</h2>
  <ol>
${sectionLinks}
  </ol>
</nav>`
    : '';

  // The authored sources section keeps its text verbatim; the shell class
  // gives it the shared normal line height and six-pixel item spacing (O6).
  const bodyHtml = r.html
    .replace(/<figure class="([^"]*\bfig\b[^"]*)"/g, '<figure class="$1 zi-wide"')
    .replace('<section class="sources">', '<section class="sources zi-sources">');
  const main = `<article class="chapter" data-slug="${ch.slug}" data-number="${ch.number}" data-title="${escAttr(ch.title)}" data-minutes="${r.minutes}">
<header class="zi-chead">
  <p class="crumb zi-crumbs">${esc(BOOK_SHORT)}<span aria-hidden="true">/</span>Part ${ch.part.roman} · ${esc(ch.part.title)}<span aria-hidden="true">/</span>Chapter ${ch.number} of ${written.length}</p>
  <div class="zi-title-row"><h1>${esc(ch.title)}</h1></div>
  <p class="lede zi-lede">${meta.lede || esc(ch.summary)}</p>
  <div class="pills zi-chips">${chips}</div>
  ${onpage}
</header>
${bodyHtml}
<nav class="zi-pager" aria-label="Chapter navigation">${prevHtml}${nextHtml}</nav>
</article>`;

  // NAV3: the old bar's "Chapter n of N / title" moved into the breadcrumb
  // above (the title is already the h1), so nothing is lost when the bar shrinks.
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Chapter',
    name: ch.title,
    position: ch.number,
    description: ch.description,
    isPartOf: { '@type': 'Book', name: config.title, ...(config.author ? { author: { '@type': 'Person', name: config.author } } : {}) },
    ...(meta.updated ? { dateModified: meta.updated } : {}),
  };
  return page({
    title: `${ch.title}`,
    description: ch.description,
    url: ch.url,
    bodyClass: 'is-chapter',
    current: ch,
    main,
    extraHead: `<script type="application/ld+json">${JSON.stringify(ld)}</script>`,
    // Chapter widgets run after book.js, which defines window.BOOK_HELPERS (deferred scripts run in order).
    tail: fs.existsSync(path.join(SRC, 'assets', 'widgets', `${ch.slug}.js`)) ? `<script src="assets/widgets/${ch.slug}.js" defer></script>` : '',
  });
}

function extraPage(p) {
  const { meta, body } = readSource(p.file);
  const r = renderBody({ slug: p.slug }, body);
  p.sections = r.sections;
  p.description = meta.description || p.summary;
  const onpage = r.sections.length
    ? `<nav class="zi-onpage" aria-label="On this page">
  <h2>On this page</h2>
  <ol>
${r.sections.map((s) => `    <li><a href="#${s.id}">${esc(s.text)}</a></li>`).join('\n')}
  </ol>
</nav>`
    : '';
  const bodyHtml = r.html
    .replace(/<figure class="([^"]*\bfig\b[^"]*)"/g, '<figure class="$1 zi-wide"')
    .replace('<section class="sources">', '<section class="sources zi-sources">');
  const main = `<article class="chapter" data-slug="${p.slug}">
<header class="zi-chead">
  <p class="zi-crumbs">Zero Index / ${esc(BOOK_SHORT)} / ${esc(p.title)}</p>
  <div class="zi-title-row"><h1>${esc(p.title)}</h1></div>
  <p class="zi-lede">${meta.lede || esc(p.summary)}</p>
  ${onpage}
</header>
${bodyHtml}
<nav class="zi-pager" aria-label="Page navigation">
  <a class="zi-pager-card" href="index.html" rel="prev"><span>Back to</span><b>${esc(kit.contentsLabel || 'Contents and map')}</b></a>
  ${written[0] ? `<a class="zi-pager-card" href="${written[0].url}" rel="next"><span>Start reading</span><b>1 · ${esc(written[0].title)}</b></a>` : ''}
</nav>
</article>`;
  return page({ title: p.title, description: p.description, url: p.url, bodyClass: 'is-page', current: p, main });
}


// ---------------------------------------------------------------- glossary

// Optional richer entries, one file per chapter: src/glossary/<slug>.json
//   { "Term as written in its dfn": { "plain": "…", "example": "In WorkSphere, …", "related": ["Other term", …] } }
const GLOSS = new Map();
if (fs.existsSync(path.join(SRC, 'glossary'))) {
  for (const f of fs.readdirSync(path.join(SRC, 'glossary')).filter((x) => x.endsWith('.json'))) {
    const data = JSON.parse(fs.readFileSync(path.join(SRC, 'glossary', f), 'utf8'));
    for (const [k, v] of Object.entries(data)) GLOSS.set(k.toLowerCase(), v);
  }
}
const glossIds = new Map();
function glossId(t) {
  if (!glossIds.has(t)) { let id = `g-${t.id.replace(/^term-/, '')}`; while ([...glossIds.values()].includes(id)) id += '-2'; glossIds.set(t, id); }
  return glossIds.get(t);
}
function glossExtra(t) {
  const g = GLOSS.get(t.name.toLowerCase());
  if (!g) return '';
  const byName = new Map(terms.map((x) => [x.name.toLowerCase(), x]));
  const rel = (g.related || []).map((r) => { const x = byName.get(String(r).toLowerCase()); return x ? `<a href="#${glossId(x)}">${esc(x.name)}</a>` : esc(r); }).join(', ');
  return `${g.plain ? `<span class="g-more"><b>Plainly:</b> ${esc(g.plain)}</span>` : ''}${g.example ? `<span class="g-more"><b>${esc(config.exampleLabel || 'Example')}:</b> ${esc(g.example)}</span>` : ''}${rel ? `<span class="g-more"><b>Related:</b> ${rel}</span>` : ''}`;
}

function glossaryPage() {
  const sorted = [...terms].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.doc.number - b.doc.number);
  const groups = new Map();
  for (const t of sorted) {
    const first = t.name[0].toUpperCase();
    const key = /[A-Z]/.test(first) ? first : '0-9';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  // A1·10: System Design's A-Z strip must include X as an empty-state control
  // even when no term starts with it, matching the complete alphabet elsewhere.
  const keys = BOOK_SLUG === 'system-design'
    ? [...(groups.has('0-9') ? ['0-9'] : []), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')].filter((k) => groups.has(k) || k === 'X')
    : [...groups.keys()];
  const body = keys.map((k) => {
    if (!groups.has(k)) return `<h2 id="g-x">X</h2><p>No terms starting with X.</p>`;
    const list = groups.get(k);
    return `<h2 id="g-${k === '0-9' ? 'num' : k.toLowerCase()}">${k}</h2>
<dl>
${list.map((t) => `<dt${GLOSS_DETAIL ? ` id="${glossId(t)}"` : ''}>${esc(t.name)}</dt><dd>${esc(t.def)} <a href="${t.doc.url}#${t.id}">Chapter ${t.doc.number}</a>${GLOSS_DETAIL ? glossExtra(t) : ''}</dd>`).join('\n')}
</dl>`;
  }).join('\n');
  // O8: SHELL's shared one-line letter bar. An empty letter is a non-focusable
  // span; the bar ends with a wide Sources link when the glossary has sources.
  const az = keys.map((k) => {
    const target = `g-${k === '0-9' ? 'num' : k.toLowerCase()}`;
    return groups.has(k) ? `<a href="#${target}">${k}</a>` : `<span class="is-empty" aria-hidden="true">${k}</span>`;
  }).join('') + (/id="sources"/.test(body) ? '<a class="zi-letterbar-wide" href="#sources">Sources</a>' : '');
  const main = `<article class="chapter glossary" data-slug="glossary">
<header class="zi-chead">
  <p class="zi-crumbs">Zero Index / ${esc(BOOK_SHORT)} / Glossary</p>
  <div class="zi-title-row"><h1>Glossary</h1></div>
  <p class="zi-lede">Every term the book defines, ${terms.length} so far, with the sentence that introduces it and a link to the place it is explained. The list is built from the chapters, so it grows as they do.</p>
</header>
<nav class="zi-letterbar" aria-label="Glossary index">${az}</nav>
${body}
<nav class="zi-pager" aria-label="Page navigation">
  <a class="zi-pager-card" href="index.html" rel="prev"><span>Back to</span><b>${esc(kit.contentsLabel || 'Contents and map')}</b></a>
  ${written[0] ? `<a class="zi-pager-card" href="${written[0].url}" rel="next"><span>Start reading</span><b>1 · ${esc(written[0].title)}</b></a>` : ''}
</nav>
</article>`;
  return page({ title: 'Glossary', description: 'Every term defined in the book, with the sentence that introduces it and a link to where it is explained.', url: 'glossary.html', bodyClass: 'is-page', current: { slug: 'glossary', sections: [] }, main });
}

// ---------------------------------------------------------------- index page

function indexPage() {
  const map = fs.readFileSync(path.join(SRC, 'pages', 'system-map.svg'), 'utf8');
  const totalMinutes = written.reduce((a, c) => a + (c.minutes || 0), 0);
  const hours = Math.round(totalMinutes / 60);
  const parts = outline.parts.map((part) => {
    const done = part.chapters.filter((c) => c.written).length;
    const items = part.chapters.map((ch) => {
      const inner = `<span class="num">${ch.number}</span><span class="what"><span class="title">${esc(ch.title)}</span><span class="sum">${esc(ch.summary)}</span></span>`;
      return ch.written
        ? `<li data-slug="${ch.slug}"><a href="${ch.url}">${inner}<span class="state" data-minutes="${ch.minutes} min">${ch.minutes} min</span></a></li>`
        : `<li class="planned"><div>${inner}<span class="state">Not written yet</span></div></li>`;
    }).join('\n');
    // UI2: the read/progress bar is gone, but the publication count is a fact
    // and stays verbatim as a plain label (no meter, no .part-prog hook).
    const prog = done
      ? `<span class="part-count">${done} of ${part.chapters.length} published</span>`
      : `<span class="part-count">${part.chapters.length} chapters, not written yet</span>`;
    return `<section class="part zi-panel${done ? '' : ' unwritten'}" id="part-${part.id}">
<div class="part-head"><h2><span class="part-no zi-chip is-book">Part ${part.roman}</span>${esc(part.title)}</h2>${prog}</div>
<p class="blurb">${esc(part.blurb)}</p>
<ol class="chapters">${items}</ol>
</section>`;
  }).join('\n');
  const byline = config.author ? `<p class="byline">By ${esc(config.author)}</p>` : '';
  const first = written[0];
  const strip = outline.parts.map((part) => {
    const done = part.chapters.filter((c) => c.written).length;
    return `<a class="dchip zi-chip" href="#part-${part.id}">${esc(part.title)} <span class="n">${done}</span></a>`;
  }).join('');
  const titleWords = config.title.split(' ');
  const titleHtml = titleWords.length > 1
    ? `${esc(titleWords.slice(0, -1).join(' '))} <span class="title-accent">${esc(titleWords[titleWords.length - 1])}</span>`
    : esc(config.title);
  const main = `<div class="home">
<header class="hero zi-chead">
  <div class="aurora" aria-hidden="true"><i class="b1"></i><i class="b2"></i></div>
  <div>
    <p class="zi-crumbs">Zero Index / ${esc(BOOK_SHORT)} / book home</p>
    <p class="tag-row"><span>Index / ${esc(config.factsChecked)}</span><span class="rule"></span><span>Book</span></p>
    <div class="zi-title-row"><h1>${titleHtml}</h1></div>
    <p class="sub zi-lede">${esc(config.subtitle)}</p>
    ${byline}
    <p class="intro">${esc(config.intro || kit.legacyIntro || config.description)}</p>
    <p class="statline"><span><b>${written.length}</b> chapters</span><span class="sep">/</span><span><b>${outline.parts.length}</b> parts</span><span class="sep">/</span><span><b>${hours}h</b> of reading</span></p>
    <div class="strip">${strip}</div>
    <p class="actions">${first ? `<a class="btn" href="${first.url}" id="start-link">Start at chapter 1</a>` : ''}${pages[0] ? `<a class="btn ghost" href="${pages[0].url}">${esc(pages[0].title)}</a>` : ''}</p>
    <p class="status" id="home-status">${written.length === chapters.length ? `All ${chapters.length} chapters are published, about ${hours} hours of reading.` : `${written.length} of ${chapters.length} chapters are published, about ${hours} hours of reading. The rest are listed below and marked as not written yet.`}</p>
  </div>
</header>
<a class="resume" id="continue-card" href="index.html" hidden><b></b><span></span></a>
<a class="resume" id="again-card" href="#contents" hidden><b></b><span></span></a>
<section class="section map" id="map" aria-labelledby="map-h">
<div class="section-head"><h2 id="map-h">${esc(config.mapTitle || kit.legacyMapTitle || 'The map')}</h2><a class="link" href="about.html">How to read →</a></div>
  <p>${esc(config.mapBlurb || kit.legacyMapBlurb || '')}</p>
  <div class="map-scroll">${map}</div>
</section>
<section class="section" aria-label="Browse by topic">
<div class="section-head"><h2>Browse by topic</h2><a class="link" href="#contents">Full contents →</a></div>
<div class="toc topic-grid" id="contents">
${parts}
</div>
</section>
</div>`;
  const ld = { '@context': 'https://schema.org', '@type': 'Book', name: config.title, description: config.description, inLanguage: config.language || 'en', ...(config.author ? { author: { '@type': 'Person', name: config.author } } : {}), ...(siteUrl ? { url: siteUrl } : {}) };
  return page({ title: '', description: config.description, url: 'index.html', bodyClass: 'is-home', current: null, main, extraHead: `<script type="application/ld+json">${JSON.stringify(ld)}</script>` });
}

// ---------------------------------------------------------------- write

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
// A standalone book has no public/shared, so carry the shared assets beside it.
// Inside the site build the prefix is ../shared/ and there is one copy at the root.
if (sharedPrefix === 'shared/' && fs.existsSync(SHARED_SRC)) {
  fs.cpSync(SHARED_SRC, path.join(OUT, 'shared'), { recursive: true });
}
// Shared browser assets come from the kit; book-specific ones are declared in kit.assets.
for (const name of ['book.js', 'figures.js', 'book.css']) {
  fs.copyFileSync(path.join(KIT_ASSETS, name), path.join(OUT, 'assets', name));
}
for (const rel of kit.assets || []) {
  const from = path.join(SRC, 'assets', rel);
  const to = path.join(OUT, 'assets', rel);
  if (!fs.existsSync(from)) throw new Error(`${ROOT}: kit.assets lists missing asset "${rel}"`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}
if (fs.existsSync(path.join(SRC, 'data'))) {
  fs.mkdirSync(path.join(OUT, 'assets', 'data'), { recursive: true });
  for (const f of fs.readdirSync(path.join(SRC, 'data'))) if (f.endsWith('.sql')) fs.copyFileSync(path.join(SRC, 'data', f), path.join(OUT, 'assets', 'data', f));
}

const outputs = new Map();
written.forEach((ch, i) => { if (!ONLY || ONLY.has(ch.slug)) outputs.set(ch.url, chapterPage(ch, i)); });
if (ONLY) for (const slug of ONLY) if (!bySlug.has(slug) || !bySlug.get(slug).written) throw new Error(`--only: "${slug}" is not a written chapter`);
pages.forEach((p) => outputs.set(p.url, extraPage(p)));
// NAV3 round 2 §F: notes.html is gone; authored asides remain in their chapters.
outputs.set('glossary.html', glossaryPage());
outputs.set('index.html', indexPage());
for (const [name, html] of outputs) fs.writeFileSync(path.join(OUT, name), html);
fs.writeFileSync(path.join(OUT, '.nojekyll'), ''); // GitHub Pages: serve the files as they are

// Search index: chapters (k: c), their sections (s), defined terms (t) and other pages (p).
const searchIndex = [];
for (const ch of written.filter((c) => c.sections)) {
  searchIndex.push({ k: 'c', t: ch.title, u: ch.url, c: `Chapter ${ch.number}`, d: ch.summary, n: ch.number, m: ch.minutes, p: ch.part.id });
  for (const s of ch.sections) searchIndex.push({ k: 's', t: s.text, u: `${ch.url}#${s.id}`, c: `Chapter ${ch.number}, ${ch.title}` });
}
for (const t of terms) searchIndex.push({ k: 't', t: t.name, u: `${t.doc.url}#${t.id}`, c: `Chapter ${t.doc.number}, ${t.doc.title}`, d: t.def });
for (const p of pages) searchIndex.push({ k: 'p', t: p.title, u: p.url, c: 'Page', d: p.summary });
searchIndex.push({ k: 'p', t: 'Glossary', u: 'glossary.html', c: 'Page', d: 'Every term the book defines, with a link to where it is explained.' });
searchIndex.push({ k: 'p', t: 'Glossary', u: 'glossary.html', c: 'Page', d: 'Every term the book defines.' });
fs.writeFileSync(path.join(OUT, 'assets', 'search-index.js'), `window.BOOK_INDEX=${JSON.stringify(searchIndex)};\n`);
// A4·3: pages never load the full index. The xref hover preview only reads
// chapter records (k === 'c'), so that is all the runtime copy carries.
fs.writeFileSync(path.join(OUT, 'assets', 'xref-index.js'),
  `window.BOOK_INDEX=${JSON.stringify(searchIndex.filter((x) => x.k === 'c'))};\n`);

if (siteUrl) {
  const urls = ['', ...pages.map((p) => p.url), ...written.map((c) => c.url)];
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${siteUrl}/${u}</loc></url>`).join('\n')}\n</urlset>\n`);
  fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`);
}

// ---------------------------------------------------------------- link check

const problems = [];
const idsOf = new Map();
for (const [name, html] of outputs) idsOf.set(name, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
for (const [name, html] of outputs) {
  for (const m of html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)) {
    const href = m[1].replace(/&amp;/g, '&');
    // ../ links point at another project on Zero Index; scripts/check-site.mjs validates them.
    if (/^(https?:|mailto:)/.test(href) || href.startsWith('../')) continue;
    const [file, hash] = href.split('#');
    const target = file || name;
    if (!outputs.has(target)) {
      if (ONLY && written.some((c) => c.url === target)) continue; // not rendered in this partial build
      problems.push(`${name}: link to missing page "${href}"`); continue;
    }
    if (hash && !idsOf.get(target).has(hash)) problems.push(`${name}: link to missing anchor "${href}"`);
  }
  const dupes = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]).filter((id, i, a) => a.indexOf(id) !== i);
  if (dupes.length) problems.push(`${name}: duplicate ids ${[...new Set(dupes)].join(', ')}`);
}

// ---------------------------------------------------------------- figure plan
// figures.plan.json says, for every figure, whether it should be playable ("play"), show values on
// hover ("values") or stay as drawn ("still"). FIGURES.md reports how far the chapters have got.
const planFile = path.join(ROOT, 'figures.plan.json');
const plan = fs.existsSync(planFile) ? JSON.parse(fs.readFileSync(planFile, 'utf8')) : {};
const tally = { play: [0, 0], values: [0, 0], still: [0, 0] };
const unplanned = [];
const pending = [];
const report = ['# Figures', '', 'Built by `node build.mjs` from `figures.plan.json` and the chapters. Do not edit by hand.', '',
  '`play`: a sequence, converted when the figure has `<ol class="steps">`. `values`: a chart, converted when its marks carry `data-tip`. `still`: stays as drawn.', ''];
const rowsByChapter = [];
for (const ch of written.filter((c) => c.figList)) {
  const want = plan[ch.slug] || {};
  const rows = [];
  for (const f of ch.figList || []) {
    const kind = want[f.id] || (f.steps ? 'play' : f.tips ? 'values' : 'still');
    const done = kind === 'play' ? f.steps : kind === 'values' ? f.tips : true;
    // Only a book that has a plan must name every figure in it.
    if (fs.existsSync(planFile) && !want[f.id]) unplanned.push(`${ch.slug}#${f.id}`);
    tally[kind][1] += 1;
    if (done) tally[kind][0] += 1; else pending.push(`${ch.slug}#${f.id} (${kind})`);
    rows.push(`| ${f.label.replace('Figure ', '')} | \`${f.id}\` | ${f.title} | ${kind} | ${kind === 'still' ? '' : done ? 'done' : 'to do'} |`);
  }
  rowsByChapter.push([`## ${ch.number}. ${ch.title} (\`${ch.slug}\`)`, '', '| No. | Id | What it shows | Kind | Status |', '|---|---|---|---|---|', ...rows, ''].join('\n'));
}
report.push(`Playable: ${tally.play[0]} of ${tally.play[1]} done. With values: ${tally.values[0]} of ${tally.values[1]} done. Still: ${tally.still[1]}.`, '', ...rowsByChapter);
if (!argOf('--out') && !ONLY) fs.writeFileSync(path.join(ROOT, 'FIGURES.md'), report.join('\n'));

const words = written.reduce((a, c) => a + (c.words || 0), 0);
const figTotal = written.reduce((a, c) => a + (c.figCount || 0), 0);
const stepTotal = written.reduce((a, c) => a + (c.stepFigs || 0), 0);
console.log(`Built ${written.length} of ${chapters.length} chapters (${words.toLocaleString('en-US')} words) and ${outputs.size - written.length} other pages into dist/`);
console.log(`${figTotal} figures: ${tally.play[0]} of ${tally.play[1]} playable ones converted, ${tally.values[0]} of ${tally.values[1]} charts with values; ${terms.length} glossary terms. See FIGURES.md.`);
{
  const seen = new Map();
  for (const t of terms) { const k = t.name.toLowerCase(); if (seen.has(k) && seen.get(k) !== t.doc.slug) console.warn(`Warning: "${t.name}" is defined in both ${seen.get(k)} and ${t.doc.slug}`); else seen.set(k, t.doc.slug); }
}
if (unplanned.length) problems.push(`figures missing from figures.plan.json: ${unplanned.join(', ')}`);
if ((strictOverride === true || process.argv.includes('--strict')) && pending.length) problems.push(`figures not converted yet: ${pending.join(', ')}`);
if (!siteUrl) console.log('Note: set "siteUrl" in book.config.json to emit canonical links, sitemap.xml and robots.txt.');
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n` + problems.map((p) => `  ${p}`).join('\n'));
  process.exit(1);
}
console.log('All internal links and anchors resolve.');
}
