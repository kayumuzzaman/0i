// Builds the hands-on labs: labs/<book>/<slug>.lab.md -> public/labs/<book>/<slug>.html,
// the labs index at public/labs/index.html, and the lab card on each chapter page.
//
// Labs belong to the site, not to one book's generator, so the three kinds of project
// (Node book, static book, single page) all get the same lab pages from this one file.
// build-site.mjs calls buildLabs() after every project is in public/ and before the search index.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLab, markdown, inline, esc, HANDS_ON } from '../shared/lab/format.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const LABS = path.join(ROOT, 'labs');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

export const BOOKS = [
  { slug: 'ai-engineering', name: 'AI Engineering' },
  { slug: 'system-design', name: 'System Design' },
  { slug: 'sql-and-nosql', name: 'SQL and NoSQL' },
  { slug: 'authentication-and-security', name: 'Behind the Login' },
  { slug: 'url-to-pixels', name: 'URL to Pixels' },
];

// Every place a lab can belong to: { slug, number, title, url (inside the book), part }.
export function chaptersOf(book) {
  if (book === 'ai-engineering') {
    const data = JSON.parse(read('projects', book, 'data', 'book.json'));
    const parts = new Map(data.parts.map((p) => [p.id, `Part ${p.roman} · ${p.title}`]));
    return data.chapters.map((c) => ({ slug: c.slug, number: c.number, title: c.title, url: `chapters/${c.slug}.html`, part: parts.get(c.part) }));
  }
  if (book === 'url-to-pixels') {
    const html = read('projects', book, 'index.html');
    const zones = { hw: 'Keys', os: 'Operating system', br: 'Browser decides', net: 'Network', srv: 'Server', rd: 'Browser draws' };
    const stages = [...html.matchAll(/<section class="stage" data-zone="(\w+)" id="(s\d+)" data-t="([^"]+)"/g)].map((m) => ({ zone: m[1], id: m[2], title: m[3] }));
    return [...new Set(stages.map((s) => s.zone))].map((zone, i) => {
      const mine = stages.filter((s) => s.zone === zone);
      return { slug: zone, number: i + 1, title: zones[zone], url: `index.html#${mine[0].id}`, part: 'Six stops', last: mine[mine.length - 1].id, stages: mine };
    });
  }
  const outline = JSON.parse(read('projects', book, 'src', 'outline.json'));
  let n = 0;
  const roman = (x) => [['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]].reduce((s, [r, v]) => { while (x >= v) { s += r; x -= v; } return s; }, '');
  return outline.parts.flatMap((p, i) => p.chapters.map((c) => ({ slug: c.slug, number: (n += 1), title: c.title, url: `${c.slug}.html`, part: `Part ${roman(i + 1)} · ${p.title}` })));
}

export function readLabs() {
  const out = [];
  for (const { slug: book, name } of BOOKS) {
    for (const chapter of chaptersOf(book)) {
      const file = path.join(LABS, book, `${chapter.slug}.lab.md`);
      if (!fs.existsSync(file)) continue;
      out.push({ ...parseLab(fs.readFileSync(file, 'utf8'), path.relative(ROOT, file)), id: `${book}/${chapter.slug}`, book, bookName: name, at: chapter, file });
    }
  }
  return out;
}

const VIZ = {
  hnsw: ['A layered graph search in 3D', 'Points sit on three stacked layers. The search enters at the sparse top layer, walks to the closest neighbour it can see, drops a layer and repeats, so it reaches the right area after a few long hops and spends its effort only near the query.'],
  'embedding-space': ['A small embedding space in 3D', 'Thirty-six short phrases placed so that similar meanings sit close together. Picking a phrase draws lines to its nearest neighbours and shows the angle between them, which is what cosine similarity measures. The positions were set by hand; in a real model, unrelated phrases usually score near 0, not near -1.'],
  layers: ['A page taken apart into layers', 'The page is drawn flat until you pull the layers apart. Some boxes have their own layer, so moving or fading them needs only the last step, compositing. The others are painted into the layer of the box they stand on, and a change to one repaints that whole layer.'],
  globe: ['How far light has to go', 'A globe with a reader and a set of data centres. Each arc shows the shortest path over the ground and the least round-trip time light in fibre could take, a limit no amount of engineering removes.'],
  ring: ['A hash ring with virtual nodes', 'Keys and servers sit on one ring. Each key belongs to the next server clockwise. Adding or removing a server moves only the keys next to its points, and more virtual nodes make the shares more even.'],
};
export const VIZ_NAMES = Object.keys(VIZ);

const ICON = {
  menu: '<svg viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 4h14M2 9h14M2 14h14"/></svg>',
  close: '<svg viewBox="0 0 18 18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l10 10M14 4L4 14"/></svg>',
};

// The theme snippet, the top bar and the drawer come from home/index.html, so they cannot drift.
function shellParts() {
  const home = read('home', 'index.html');
  const theme = /<script>\(function\(\)\{var d=document[\s\S]*?<\/script>/.exec(home)[0];
  const search = /<button class="zi-bar-search"[\s\S]*?<\/button>/.exec(home)[0];
  const actions = /<div class="zi-bar-actions">[\s\S]*?<\/div>/.exec(home)[0];
  const books = /<ul class="zi-drawer-books"[\s\S]*?<\/ul>/.exec(home)[0];
  return { theme, search, actions, books };
}

function page({ up, title, description, canonical, book, main, tail, links, bookName, bookUrl }) {
  const s = shellParts();
  const books = s.books.replace(/href="([^"]+)"/g, (_m, u) => `href="${up}${u}"`);
  return `<!doctype html>
<html lang="en"${book ? ` data-book="${book}"` : ''} data-zi-root="${up}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${s.theme}
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Zero Index">
<meta property="og:url" content="${canonical}">
<meta name="twitter:card" content="summary">
<link rel="preload" as="font" type="font/woff2" crossorigin href="${up}shared/fonts/atkinson-hyperlegible-latin-400-normal.woff2">
<link rel="preload" as="font" type="font/woff2" crossorigin href="${up}shared/fonts/jetbrains-mono-latin-400-normal.woff2">
<link rel="stylesheet" href="${up}shared/fonts.css">
<link rel="stylesheet" href="${up}shared/tokens.css">
<link rel="stylesheet" href="${up}shared/base.css">
<link rel="stylesheet" href="${up}shared/components.css">
<link rel="stylesheet" href="${up}shared/lab/lab.css">
<script src="${up}shared/zi.js" defer></script>
<script src="${up}shared/search/palette.js" defer></script>
</head>
<body class="lab-body">
<a class="zi-skip" href="#main">Skip to content</a>
<header class="zi-bar zi-top" data-zi-bar>
  <button class="zi-iconbtn zi-bar-menu" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="zi-drawer" data-zi-drawer-open>${ICON.menu}</button>
  <a class="zi-brand" href="${up}index.html" aria-label="0i, Zero Index, home"><span class="zi-mark" aria-hidden="true">0i</span></a>
  <a class="lab-crumb" href="${bookUrl || `${up}labs/index.html`}">${esc(bookName || 'Labs')}</a>
  ${s.search}
  ${s.actions}
</header>
<nav class="zi-drawer" id="zi-drawer" aria-label="Site menu" hidden>
  <div class="zi-drawer-head"><span class="zi-drawer-title">Menu</span><button class="zi-iconbtn" type="button" aria-label="Close menu" data-zi-drawer-close>${ICON.close}</button></div>
  <p class="zi-drawer-label">Five books</p>
  ${books}
  <hr class="zi-menu-sep" aria-hidden="true">
  <nav class="zi-booklinks" aria-label="On this page"><p class="zi-booklinks-label">On this page</p><ul>
${links.map(([ico, text, href]) => `    <li><a href="${href}"><span class="zi-booklinks-ico" data-ico="${ico}" aria-hidden="true"></span><span>${esc(text)}</span></a></li>`).join('\n')}
  </ul></nav>
</nav>
<main class="zi-main" id="main" tabindex="-1">
${main}
</main>
<footer class="zi-foot">
  <div class="zi-foot-top"><p class="zi-foot-brand">0i / Labs</p><p class="zi-foot-tagline">Read it, then prove it.</p></div>
  <p class="zi-foot-facts">Answers and progress stay in this browser · © 2026 Zero Index</p>
</footer>
${tail}
</body>
</html>
`;
}

const list = (items, tag = 'ol') => `<${tag}>${items.map((x) => `<li>${x}</li>`).join('')}</${tag}>`;
const pre = (code, cls = 'lab-pre') => `<pre class="${cls}"><code>${esc(code)}</code></pre>`;

// What a reader without JavaScript sees in place of the live task.
function fallback(t) {
  if (HANDS_ON.has(t.kind)) return pre(t.starter);
  if (t.kind === 'number') return list(t.fields.map((f) => `${inline(f.label)}${f.unit ? ` (${esc(f.unit)})` : ''}`), 'ul');
  if (t.kind === 'order') return list([...t.steps].sort().map(inline), 'ul');
  if (t.kind === 'sort') return `<p>Groups: ${t.buckets.map(esc).join(', ')}.</p>${list(t.items.map((x) => inline(x.text)), 'ul')}`;
  return list(t.options.map((o) => inline(o.text)), 'ul');
}
function solution(t) {
  if (HANDS_ON.has(t.kind)) return pre(t.solution);
  if (t.kind === 'number') return list(t.fields.map((f) => `${inline(f.label)}: <b>${f.answer.toLocaleString('en-US', { maximumFractionDigits: 6 })}</b>${f.unit ? ` ${esc(f.unit)}` : ''}`), 'ul');
  if (t.kind === 'order') return list(t.steps.map(inline));
  if (t.kind === 'sort') return list(t.items.map((x) => `${inline(x.text)}: <b>${esc(x.bucket)}</b>${x.why ? `. ${inline(x.why)}` : ''}`), 'ul');
  return list(t.options.map((o) => `<b>${o.right ? 'Right' : 'Wrong'}:</b> ${inline(o.text)}. ${inline(o.why)}`), 'ul');
}

function taskHtml(t, i, lab, up) {
  const chapterUrl = `${up}${lab.book}/${lab.at.url}`;
  const see = t.see ? `<a class="lab-see" href="${chapterUrl.split('#')[0]}#${t.see}">Reread this part of the chapter</a>` : '';
  const hints = t.hints.map((h, n) => `<details class="lab-hint"><summary>Hint ${n + 1}</summary><p>${inline(h)}</p></details>`).join('');
  const provided = t.setup ? `<details class="lab-provided"><summary>Code you are given</summary>${pre(t.setup)}</details>` : '';
  const before = t.before ? `<details class="lab-provided"><summary>SQL that has already run</summary>${pre(t.before)}</details>` : '';
  const tests = t.tests ? `<details class="lab-tests"><summary>Read the checks</summary>${pre(t.tests)}</details>` : '';
  return `<section class="lab-task" id="task-${t.id}" data-kind="${t.kind}" aria-labelledby="h-${t.id}">
<header class="lab-task-head"><h2 id="h-${t.id}"><span class="lab-num">${i + 1}</span> ${inline(t.title)}</h2><span class="lab-state" aria-live="polite">To do</span></header>
<div class="lab-prose">${markdown(t.prose)}</div>
${provided}${before}
<div class="lab-work">${fallback(t)}</div>
<div class="lab-out" role="status" aria-live="polite"></div>
<div class="lab-why" hidden><p><b>Why this matters.</b> ${inline(t.why)}</p></div>
<div class="lab-help">${hints}${tests}<details class="lab-solution"><summary>Show a solution</summary>${solution(t)}</details>${see}</div>
</section>`;
}

function vizHtml(name) {
  const [title, text] = VIZ[name];
  return `<figure class="lab-viz" data-viz="${name}">
<div class="viz-stage"><button type="button" class="zi-btn is-go" data-viz-start>Start the 3D view</button></div>
<p class="viz-status" role="status" aria-live="polite"></p>
<div class="viz-controls"></div>
<figcaption><b>${esc(title)}.</b> ${esc(text)}</figcaption>
</figure>`;
}

function labPage(lab, prev, next, base) {
  const up = '../../';
  const chapterUrl = `${up}${lab.book}/${lab.at.url}`;
  const where = lab.book === 'url-to-pixels' ? `Stop ${lab.at.number}` : `Chapter ${lab.at.number}`;
  const data = { tasks: lab.tasks.map(({ prose, hints, why, see, wrong, ...t }) => t) };
  const main = `<article data-lab="${lab.id}">
<header class="zi-chead">
  <p class="zi-crumbs"><a href="../index.html">Labs</a> / <a href="../index.html#${lab.book}">${esc(lab.bookName)}</a> / <a href="${chapterUrl}">${where}: ${esc(lab.at.title)}</a></p>
  <div class="zi-title-row"><h1>${inline(lab.title)}</h1></div>
  <p class="zi-lede">${inline(lab.goal)}</p>
  <div class="zi-chips"><span class="zi-chip is-book">Lab</span><span class="zi-chip"><b>${lab.minutes}</b> min</span><span class="zi-chip"><b>${lab.tasks.length}</b> tasks</span><span class="zi-chip">Runs in this page</span></div>
  <div class="lab-meter" id="lab-meter"><span class="lab-meter-bar" aria-hidden="true"></span><span id="lab-count">${lab.tasks.length} tasks</span></div>
</header>
<noscript><p class="lab-note">This lab needs JavaScript to run and check your answers. Without it you can still read every task, hint and solution below.</p></noscript>
<div class="lab-prose lab-intro">${markdown(lab.intro)}</div>
${lab.viz ? vizHtml(lab.viz) : ''}
${lab.tasks.map((t, i) => taskHtml(t, i, lab, up)).join('\n')}
<section class="lab-finish" id="lab-finish" aria-labelledby="lab-finish-h"><h2 id="lab-finish-h">Where you are</h2><p id="lab-finish-text">Finish each task to complete the lab.</p>
<p><a class="zi-btn" href="${chapterUrl}">Back to the chapter</a> <a class="zi-btn is-quiet" href="../index.html#${lab.book}">All labs</a></p></section>
<nav class="zi-pager" aria-label="Lab navigation">
${prev ? `<a class="zi-pager-card" href="${up}labs/${prev.id}.html" rel="prev"><span>Previous lab</span><b>${inline(prev.title)}</b></a>` : `<a class="zi-pager-card" href="../index.html" rel="prev"><span>Back to</span><b>All labs</b></a>`}
${next ? `<a class="zi-pager-card" href="${up}labs/${next.id}.html" rel="next"><span>Next lab</span><b>${inline(next.title)}</b></a>` : '<span></span>'}
</nav>
</article>
<script type="application/json" id="lab-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  return page({
    up, title: `${lab.title} | Lab for ${lab.at.title}`, description: lab.goal, canonical: `${base}/labs/${lab.id}.html`, book: lab.book, bookName: lab.bookName, bookUrl: `${up}${lab.book}/index.html`, main,
    links: [['practice', 'All labs', '../index.html'], ['contents', `${where}: ${lab.at.title}`, chapterUrl], ...lab.tasks.map((t, i) => ['start', `${i + 1}. ${t.title.replace(/`/g, '')}`, `#task-${t.id}`])],
    tail: `<script type="module" src="${up}shared/lab/lab.js"></script>`,
  });
}

function hubPage(labs, base) {
  const up = '../';
  const tasks = labs.reduce((n, l) => n + l.tasks.length, 0);
  const total = BOOKS.reduce((n, b) => n + chaptersOf(b.slug).length, 0);
  const sections = BOOKS.filter((b) => labs.some((l) => l.book === b.slug)).map((b) => {
    const mine = labs.filter((l) => l.book === b.slug);
    const parts = [...new Set(mine.map((l) => l.at.part))];
    return `<section class="hub-book" id="${b.slug}" data-book="${b.slug}" aria-labelledby="hub-${b.slug}">
<div class="hub-head"><h2 id="hub-${b.slug}">${esc(b.name)}</h2><span class="hub-count" data-hub-count="${b.slug}">${mine.length} labs</span></div>
${parts.map((p) => `<h3>${esc(p)}</h3>
<ol class="hub-list">${mine.filter((l) => l.at.part === p).map((l) => `<li data-lab-id="${l.id}" data-n="${l.tasks.length}"><a href="${l.id}.html"><span class="hub-dot" aria-hidden="true"></span><span class="hub-text"><b>${inline(l.title)}</b><small>${l.at.number} · ${esc(l.at.title)}</small></span><span class="hub-meta">${l.viz ? '<span class="zi-chip">3D</span>' : ''}<span class="hub-state">${l.minutes} min</span></span></a></li>`).join('')}</ol>`).join('\n')}
</section>`;
  }).join('\n');
  const main = `<header class="zi-chead">
  <p class="zi-crumbs"><a href="../index.html">0i</a> / Labs</p>
  <div class="zi-title-row"><h1>Labs</h1></div>
  <p class="zi-lede">${labs.length >= total ? 'One lab for every chapter.' : `Labs for ${labs.length} of ${total} chapters so far.`} You write the code, the query or the numbers, and the page checks them. Nothing to install and no account.</p>
  <div class="zi-chips"><span class="zi-chip"><b>${labs.length}</b> labs</span><span class="zi-chip"><b>${tasks}</b> tasks</span></div>
</header>
<div class="hub-tools" id="hub-tools" hidden>
  <p class="hub-total" id="hub-total" aria-live="polite"></p>
  <div class="hub-filters" role="group" aria-label="Show">
    <button type="button" class="hub-filter" data-filter="all" aria-pressed="true">All</button>
    <button type="button" class="hub-filter" data-filter="new" aria-pressed="false">Not started</button>
    <button type="button" class="hub-filter" data-filter="open" aria-pressed="false">In progress</button>
    <button type="button" class="hub-filter" data-filter="done" aria-pressed="false">Done</button>
  </div>
  <a class="zi-btn is-go" id="hub-next" href="#main">Start the first lab</a>
</div>
<p class="lab-note" id="hub-empty" hidden>No labs match this filter.</p>
${sections}
<p class="hub-reset"><button type="button" class="zi-btn is-quiet" id="hub-reset" hidden>Clear all lab progress</button></p>`;
  return page({
    up, title: 'Labs | 0i', description: `${labs.length} hands-on labs for the five books, checked in your browser.`, canonical: `${base}/labs/`, main,
    links: BOOKS.filter((b) => labs.some((l) => l.book === b.slug)).map((b) => ['contents', `${b.name} labs`, `#${b.slug}`]),
    tail: `<script type="module" src="${up}shared/lab/hub.js"></script>`,
  });
}

// The card that sends a reader from a chapter to its lab.
function card(lab, up) {
  const hands = lab.tasks.filter((t) => HANDS_ON.has(t.kind)).length;
  return `<aside class="zi-labcard" id="lab-card" data-lab-card="${lab.id}" data-n="${lab.tasks.length}" aria-label="Lab for this ${lab.book === 'url-to-pixels' ? 'stop' : 'chapter'}">
<p class="zi-labcard-kicker">Lab in your browser · ${lab.minutes} min · ${lab.tasks.length} tasks${hands ? `, ${hands} hands-on` : ''}</p>
<p class="zi-labcard-title">${inline(lab.title)}</p>
<p class="zi-labcard-goal">${inline(lab.goal)}</p>
<p class="zi-labcard-go"><a class="zi-btn is-go" href="${up}labs/${lab.id}.html">Start the lab</a> <span class="zi-labcard-state" data-lab-state></span></p>
</aside>
`;
}

function injectCard(PUBLIC, lab) {
  const nested = lab.book === 'ai-engineering';
  const up = nested ? '../../' : '../';
  const file = path.join(PUBLIC, lab.book, lab.at.url.split('#')[0]);
  let html = fs.readFileSync(file, 'utf8');
  const script = `<script type="module" src="${up}shared/lab/card.js"></script>`;
  let done;
  if (lab.book === 'url-to-pixels') {
    const id = `lab-card-${lab.at.slug}`;
    const mark = `<!-- lab-card:${lab.at.slug} -->`;
    done = html.replace(mark, card(lab, up).replace('id="lab-card"', `id="${id}"`));
  } else {
    done = html.replace(/<nav class="zi-pager"/, () => `${card(lab, up)}<nav class="zi-pager"`);
    done = done.replace(/(<div class="[^"]*zi-chips[^"]*">)([\s\S]*?)(<\/div>)/, (_m, a, b, c) => `${a}${b}<a class="pill zi-chip" href="#lab-card">Lab, <b>${lab.minutes}</b> min</a>${c}`);
  }
  if (done === html) throw new Error(`${lab.id}: no place for the lab card in ${path.relative(PUBLIC, file)}`);
  if (!done.includes(script)) done = done.replace('</body>', `${script}\n</body>`);
  fs.writeFileSync(file, done);
}

// Adds "Labs" to the "This book" list in every book page's menu.
function linkLabsInMenus(PUBLIC, books) {
  for (const book of books) {
    const dir = path.join(PUBLIC, book);
    const walk = (d, up) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== 'assets' && e.name !== 'data') walk(p, `../${up}`); continue; }
        if (!e.name.endsWith('.html')) continue;
        const html = fs.readFileSync(p, 'utf8');
        const out = html.replace(/(<nav class="zi-booklinks"[\s\S]*?)(\s*<\/ul>)/, (_m, a, b) => `${a}\n    <li><a href="${up}labs/index.html#${book}"><span class="zi-booklinks-ico" data-ico="practice" aria-hidden="true"></span><span>Labs</span></a></li>${b}`);
        if (out !== html) fs.writeFileSync(p, out);
      }
    };
    walk(dir, '../');
  }
}

export function buildLabs({ PUBLIC, base }) {
  const labs = readLabs();
  if (!labs.length) return { labs: 0, tasks: 0, byBook: {} };
  const dir = path.join(PUBLIC, 'labs');
  fs.mkdirSync(dir, { recursive: true });
  for (const b of BOOKS) {
    const mine = labs.filter((l) => l.book === b.slug);
    mine.forEach((lab, i) => {
      fs.mkdirSync(path.join(dir, b.slug), { recursive: true });
      fs.writeFileSync(path.join(dir, `${lab.id}.html`), labPage(lab, mine[i - 1], mine[i + 1], base));
      injectCard(PUBLIC, lab);
    });
  }
  linkLabsInMenus(PUBLIC, [...new Set(labs.map((l) => l.book))]);
  fs.writeFileSync(path.join(dir, 'index.html'), hubPage(labs, base));
  fs.writeFileSync(path.join(dir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...labs.map((l) => `${l.id}.html`)].map((u) => `  <url><loc>${base}/labs/${u}</loc></url>`).join('\n')}\n</urlset>\n`);
  const byBook = {};
  for (const l of labs) byBook[l.book] = (byBook[l.book] || 0) + 1;
  return { labs: labs.length, tasks: labs.reduce((n, l) => n + l.tasks.length, 0), byBook };
}
