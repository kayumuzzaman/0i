#!/usr/bin/env node
// Build every project into public/ with the production URL structure.
// No dependencies; run from anywhere with `node scripts/build-site.mjs`.
//
// The project list comes from projects/*/project.json, ordered by "order".
// scripts/site.config.json now holds only the production baseUrl.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildLabs, readLabs } from './labs.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'site.config.json'), 'utf8'));
const PUBLIC = path.join(ROOT, 'public');
const BASE = String(CONFIG.baseUrl).replace(/\/+$/, '');
// The AI Engineering source code lives in the labs mirror, not on this site.
const LABS = 'https://github.com/kayumuzzaman/ai-engineering-labs/blob/main';

const PROJECTS_DIR = path.join(ROOT, 'projects');
const PROJECTS = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(PROJECTS_DIR, entry.name, 'project.json')))
  .map((entry) => JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, entry.name, 'project.json'), 'utf8')))
  .sort((a, b) => a.order - b.order);
if (!PROJECTS.length) throw new Error('no projects/*/project.json found');

const AI_ALLOWED_DIRS = ['chapters', 'parts', 'appendix', 'projects', 'assets', 'data'];

function copyDir(from, to, { keepDotfiles = false } = {}) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (!keepDotfiles && entry.name.startsWith('.') && entry.name !== '.nojekyll') continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst, { keepDotfiles });
    else if (entry.isFile()) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  }
}

function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

// Reader pages link to code/ and .github/ files that are intentionally not published
// here. Point those links at the labs repository, where the files do exist.
function rewriteSourceLinks(html) {
  return html.replace(
    /(\bhref=")((?:\.\.\/)*)(code|tools|\.github)\/([^"#]*)(#[^"]*)?"/g,
    (_m, attr, _up, dir, rest, frag = '') => `${attr}${LABS}/${dir}/${rest}${frag}"`,
  );
}

function rewriteHtmlInDir(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) count += rewriteHtmlInDir(p);
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      const before = fs.readFileSync(p, 'utf8');
      const after = rewriteSourceLinks(before);
      if (after !== before) {
        fs.writeFileSync(p, after);
        count += 1;
      }
    }
  }
  return count;
}

function buildNodeBook(project) {
  const dest = path.join(PUBLIC, project.slug);
  const result = spawnSync(process.execPath, ['build.mjs', '--out', dest], {
    cwd: path.join(ROOT, 'projects', project.slug),
    env: { ...process.env, SITE_URL: `${BASE}/${project.slug}`, SITE_SHARED_BASE: '../shared/' },
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error(`build failed for ${project.slug}`);
  // The root robots.txt and sitemap index are built below; per-book robots.txt is noise.
  fs.rmSync(path.join(dest, 'robots.txt'), { force: true });
}

function buildStatic(project) {
  const src = path.join(ROOT, 'projects', project.slug);
  const dest = path.join(PUBLIC, project.slug);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.isFile() && (entry.name.endsWith('.html') || entry.name === '.nojekyll')) {
      copyFile(path.join(src, entry.name), path.join(dest, entry.name));
    } else if (entry.isDirectory() && AI_ALLOWED_DIRS.includes(entry.name)) {
      // Explicit allow-list: never copy code/, tools/, docs/, .github/, .devcontainer/
      // or any other configuration directory into the published site.
      copyDir(path.join(src, entry.name), path.join(dest, entry.name));
    }
  }
  if (project.publish === 'allow-list') {
    const rewritten = rewriteHtmlInDir(dest);
    console.log(`  rewrote source links in ${rewritten} AI Engineering pages to the labs repository`);
  }
}

// Counts on the home tiles come from each project's own source: the three
// Node books from their outline, AI Engineering from its chapters folder and
// URL to Pixels from its stage sections. Nothing here is invented data.
function chapterInfo(project) {
  const dir = path.join(ROOT, 'projects', project.slug);
  if (project.kind === 'node-book') {
    const outline = JSON.parse(fs.readFileSync(path.join(dir, 'src', 'outline.json'), 'utf8'));
    const count = (outline.parts || []).reduce((total, part) =>
      total + (part.chapters || []).filter((ch) => ch.written !== false).length, 0);
    return { count, label: 'chapters' };
  }
  if (project.kind === 'static-book') {
    const count = fs.readdirSync(path.join(dir, 'chapters')).filter((f) => f.endsWith('.html')).length;
    return { count, label: 'chapters' };
  }
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const count = (html.match(/<section class="stage"/g) || []).length;
  return { count, label: 'stages' };
}

// D5: navigation uses short names; full titles appear only on a book's own
// home page and as the shelf-card subtitle. The full title for Behind the
// Login is its own short name, so that card repeats it by design.
const BOOK_TITLES = {
  'ai-engineering': { short: 'AI Engineering', full: 'From Zero to AI Engineer' },
  'system-design': { short: 'System Design', full: 'The System Design Fieldbook' },
  'sql-and-nosql': { short: 'SQL and NoSQL', full: 'SQL and NoSQL' },
  'authentication-and-security': { short: 'Behind the Login', full: 'Behind the Login' },
  'url-to-pixels': { short: 'URL to Pixels', full: 'What happens when you type google.com and press Enter?' },
};

// Each shelf card carries its own line-art icon: a network, a database, a
// lock, a browser window and a signpost. The art is original to this site.
const BOOK_ICONS = {
  'ai-engineering': '<circle cx="22" cy="14" r="4"/><circle cx="45" cy="26" r="4"/><circle cx="22" cy="40" r="4"/><path d="M25 16 42 24M25 38 42 28M22 18v18"/>',
  'system-design': '<rect x="11" y="10" width="18" height="12" rx="2"/><rect x="37" y="10" width="18" height="12" rx="2"/><rect x="24" y="32" width="18" height="12" rx="2"/><path d="M20 22v6h26v-6M33 28v4"/>',
  'sql-and-nosql': '<ellipse cx="33" cy="12" rx="20" ry="6"/><path d="M13 12v28c0 3.3 9 6 20 6s20-2.7 20-6V12M13 26c0 3.3 9 6 20 6s20-2.7 20-6"/>',
  'authentication-and-security': '<path d="M22 23v-6a11 11 0 0 1 22 0v6"/><rect x="17" y="23" width="32" height="23" rx="4"/><circle cx="33" cy="34" r="3"/><path d="M33 37v4"/>',
  'url-to-pixels': '<rect x="9" y="10" width="48" height="32" rx="4"/><path d="M9 19h48M15 15h2M21 15h2"/><path d="M25 32h16m-5-5 5 5-5 5"/>'
};

function labsCount() {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'projects', 'ai-engineering', 'data', 'book.json'), 'utf8'));
  return (data.projects || []).length;
}

function card(project, labs) {
  // Relative, so the home page works locally and in previews, not only on the live host.
  const { count, label } = chapterInfo(project);
  const sticker = label === 'chapters' && project.slug === 'ai-engineering'
    ? `${count} ${label} · ${labs} projects`
    : `${count} ${label}`;
  const icon = BOOK_ICONS[project.slug] || BOOK_ICONS['system-design'];
  const titles = BOOK_TITLES[project.slug] || { short: project.title, full: project.title };
  return `      <a class="home-book" data-book="${project.book}" href="${project.slug}/index.html">
        <span class="home-book-tile" aria-hidden="true"><svg viewBox="0 0 66 52">${icon}</svg></span>
        <span class="zi-chip is-book home-book-count">${sticker}</span>
        <h3>${titles.short}</h3>
        <p class="home-book-sub">${titles.full}</p>
        <p class="home-book-blurb">${project.subtitle}</p>
        <p class="home-book-desc">${project.description}</p>
        <span class="home-book-foot"><span class="home-slug">/${project.slug}</span><span class="home-open">Open →</span></span>
      </a>`;
}

// Hero numbers are counted from the same sources as the cards, never invented.
function heroFacts() {
  const labs = readLabs().length;
  const counts = PROJECTS.map(chapterInfo);
  const sum = (label) => counts.filter((info) => info.label === label).reduce((n, info) => n + info.count, 0);
  return [
    `<span><b>${PROJECTS.length}</b> books</span>`,
    `<span><b>${sum('chapters')}</b> chapters</span>`,
    `<span><b>${sum('stages')}</b> stages</span>`,
    `<span><b>${labs}</b> labs</span>`,
    '<span><b>0</b> sign-ups</span>'
  ].join('');
}

// Published labels for the home continue card. UI2 reads the `last` records in
// localStorage itself; this data only gives each saved slug its real book title.
function writeContinueData() {
  const books = {};
  for (const project of PROJECTS) {
    const titles = BOOK_TITLES[project.slug] || { short: project.title };
    books[project.slug] = { title: titles.short, path: '/' + project.slug };
  }
  fs.writeFileSync(path.join(PUBLIC, 'home-continue-data.js'), `window.ZI_HOME_BOOKS = ${JSON.stringify(books)};\n`);
}

function buildHome() {
  const homeDir = path.join(ROOT, 'home');
  const template = fs.readFileSync(path.join(homeDir, 'index.html'), 'utf8');
  const labs = labsCount();
  const cards = PROJECTS.map((project) => card(project, labs)).join('\n');
  const html = template.replace('<!-- PROJECT_CARDS -->', cards)
    .replace('<!-- HERO_FACTS -->', heroFacts());
  if (html.includes('<!-- PROJECT_CARDS -->') || html.includes('<!-- HERO_FACTS -->')) {
    throw new Error('home/index.html is missing a build marker');
  }
  fs.writeFileSync(path.join(PUBLIC, 'index.html'), html);
  // home.css and continue.js are sources too (D6 removed the interim search page).
  for (const entry of fs.readdirSync(homeDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== 'index.html') {
      copyFile(path.join(homeDir, entry.name), path.join(PUBLIC, entry.name));
    }
  }
  writeContinueData();
}

function writeRootFiles() {
  fs.writeFileSync(path.join(PUBLIC, '.nojekyll'), '');
  fs.writeFileSync(path.join(PUBLIC, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n`);
  const books = PROJECTS.filter((p) => p.kind === 'node-book');
  const entries = [...books.map((p) => p.slug), 'labs'].map((slug) => `  <sitemap><loc>${BASE}/${slug}/sitemap.xml</loc></sitemap>`).join('\n');
  fs.writeFileSync(path.join(PUBLIC, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</sitemapindex>\n`);
}

fs.rmSync(PUBLIC, { recursive: true, force: true });
fs.mkdirSync(PUBLIC, { recursive: true });
// One copy of the shared assets (fonts, and later the design layer) for the whole site.
copyDir(path.join(ROOT, 'shared'), path.join(PUBLIC, 'shared'));

for (const project of PROJECTS) {
  console.log(`Building ${project.slug} (${project.kind})...`);
  if (project.kind === 'node-book') buildNodeBook(project);
  else buildStatic(project);
}
buildHome();
// Lab pages, the labs index and the lab card on each chapter (labs/<book>/<slug>.lab.md).
{
  const built = buildLabs({ PUBLIC, base: BASE });
  console.log(`Built ${built.labs} labs with ${built.tasks} tasks`);
}
writeRootFiles();

// One icon for every page, so that browsers do not ask the server for /favicon.ico.
{
  const add = (dir, up) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) add(p, `${up}../`);
      else if (e.name.endsWith('.html')) {
        const html = fs.readFileSync(p, 'utf8');
        if (html.includes('</head>') && !html.includes('rel="icon"')) fs.writeFileSync(p, html.replace('</head>', `<link rel="icon" href="${up}shared/icon.svg" type="image/svg+xml">\n</head>`));
      }
    }
  };
  add(PUBLIC, '');
}

// NAV3 search index — after every project is built, before check-site.mjs.
{
  const result = spawnSync(process.execPath, ['scripts/build-search-index.mjs'], {
    cwd: ROOT, env: process.env, stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('search index build failed');
}

console.log(`Built ${PROJECTS.length} projects into ${PUBLIC}`);
