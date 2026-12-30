#!/usr/bin/env node
// Page check: open the new and changed interactive pages of System Design, SQL and NoSQL
// and Behind the Login in Chromium, at a desktop and a phone width, and save screenshots.
//
// Usage: node scripts/build-site.mjs && node scripts/page-check.mjs [filter]
//
// For every page it fails on a console error, an uncaught error, a failed request or a
// page that scrolls sideways at the phone width. Then it uses what the page offers:
//   - SQL and NoSQL "Write it yourself" questions: a listed wrong query is rejected and the
//     book's answer is accepted, in the page's own PostgreSQL;
//   - multiple-choice questions, every one: the right option says it is right, a wrong one does not;
//   - figures with a player: Next moves to another step;
//   - System Design "Decide first" blocks and hidden follow-up answers: closed at first,
//     open when pressed;
//   - labs whose task gives only the problem: the editor holds no answer, the solution is
//     closed, and checking the empty starter fails;
//   - the Behind the Login companion's passkey page (its own server, not the static site):
//     it explains itself where the browser has no passkey support or no passkey is used,
//     and with a virtual authenticator a passkey is added and then used to sign in, on an
//     account whose address was confirmed with the link from the outbox.
//   - the menu, the search and the keys of a figure, on one page, since all pages share them.
// Screenshots go to page-check/: the whole of each new page and the first screen of the others, as
// JPEG, plus PNGs of the parts it pressed.
//
// Serves public/ at http://127.0.0.1:8143/0i/ from this process and uses the Playwright
// install of the AI Engineering site tests, as scripts/offline.mjs does.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'page-check');
const SITE_TESTS = path.join(ROOT, 'projects', 'ai-engineering', 'tools', 'site-tests', 'node_modules');
const COMPANION = path.join(ROOT, 'projects', 'authentication-and-security', 'companion');
const PORT = Number(process.env.PAGE_CHECK_PORT || 8143);
const PREFIX = '/0i/';
const FILTER = process.argv[2] || '';

const WIDTHS = [
  { name: 'desktop', viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false },
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

// The pages to open are found in the built site, so a new chapter with these parts is checked
// without editing this list.
function built(book, re) {
  const dir = path.join(PUBLIC, book);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.html') && re.test(fs.readFileSync(path.join(dir, f), 'utf8'))).sort();
}

function pages() {
  const list = [];
  const seen = new Set();
  const add = (file, opts = {}) => { if (!seen.has(file)) { seen.add(file); list.push({ file, ...opts }); } };
  // SQL and NoSQL: the empty-editor questions, the new pages, and the chapters whose questions were rewritten.
  for (const f of built('sql-and-nosql', /class="drill"/)) add(`sql-and-nosql/${f}`, { drills: true, full: true });
  for (const f of ['run-yourself.html', 'mongodb.html', 'redis.html', 'dynamodb.html', 'about.html']) add(`sql-and-nosql/${f}`, { full: true });
  for (const f of built('sql-and-nosql', /class="mcq/)) add(`sql-and-nosql/${f}`);
  for (const f of built('labs/sql-and-nosql', /Write your query here/)) add(`labs/sql-and-nosql/${f}`, { lab: true, full: true, needBare: true });
  // Behind the Login: the two new chapters, the provider comparison, the "Do it for real" chapters and the
  // chapters whose questions were rewritten.
  for (const f of ['nextjs-login.html', 'email-links.html', 'oauth2.html', 'about.html']) add(`authentication-and-security/${f}`, { full: true });
  for (const f of built('authentication-and-security', /Do it for real/)) add(`authentication-and-security/${f}`);
  for (const f of built('authentication-and-security', /class="mcq/)) add(`authentication-and-security/${f}`);
  for (const f of ['nextjs-login.html', 'email-links.html']) add(`labs/authentication-and-security/${f}`, { lab: true, full: true });
  // System Design: the two new chapters, every chapter with "Decide first" blocks or hidden follow-up answers,
  // and every lab with a task that gives only the problem.
  for (const f of ['lld-design-it-yourself.html', 'hld-design-it-yourself.html', 'about.html']) add(`system-design/${f}`, { full: true });
  for (const f of built('system-design', /class="note decide"|<details class="reveal"/)) add(`system-design/${f}`);
  for (const f of built('labs/system-design', /no starter code/i)) add(`labs/system-design/${f}`, { lab: true, needBare: true });
  // AI Engineering: chapters 16 to 43 were rewritten, Project I is new, and the capstone and Run the code
  // changed with them. Their labs are checked too.
  // Their first screen only: some are too long for one full-page picture.
  for (const f of built('ai-engineering/chapters', /./)) if (Number(f.slice(0, 2)) >= 16) add(`ai-engineering/chapters/${f}`);
  for (const f of ['projects/i-fine-tune.html', 'capstone.html', 'run-the-code.html']) add(`ai-engineering/${f}`, { full: true });
  for (const f of built('labs/ai-engineering', /./)) if (Number(f.slice(0, 2)) >= 16) add(`labs/ai-engineering/${f}`, { lab: true });
  return list;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.sql': 'text/plain; charset=utf-8', '.gz': 'application/gzip', '.wasm': 'application/wasm',
  '.data': 'application/octet-stream', '.tar': 'application/x-tar',
};

function makeServer() {
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400).end(); return; }
    if (!pathname.startsWith(PREFIX)) { res.writeHead(404).end('not found'); return; }
    let rel = pathname.slice(PREFIX.length);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(PUBLIC, rel);
    if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(PORT, '127.0.0.1', () => resolve(server)); });
}

const problems = [];
const notes = [];
const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
const fail = (where, what) => { problems.push(`${where}: ${what}`); console.error(`FAIL ${where}: ${what}`); };

function watch(tab, where) {
  tab.on('console', (msg) => { if (msg.type() === 'error') fail(where, `console error: ${msg.text().slice(0, 300)}`); });
  tab.on('pageerror', (err) => fail(where, `uncaught error: ${String(err && err.message || err).slice(0, 300)}`));
  tab.on('requestfailed', (req) => fail(where, `request failed: ${req.url()} (${req.failure() && req.failure().errorText})`));
  tab.on('response', (r) => { if (r.status() >= 400) fail(where, `HTTP ${r.status()} for ${r.url()}`); });
}

async function overflow(tab) {
  return tab.evaluate(() => {
    const doc = document.documentElement;
    const over = doc.scrollWidth - window.innerWidth;
    if (over <= 1) return null;
    // Name the widest elements that stick out, to say where to look.
    const culprits = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.right > window.innerWidth + 1 && r.width > 0) {
        const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '');
        culprits.push(`${name} (right edge ${Math.round(r.right)})`);
        if (culprits.length >= 5) break;
      }
    }
    return `${over}px wider than the screen; ${culprits.join(', ')}`;
  });
}

async function shot(locator, file) {
  try { await locator.scrollIntoViewIfNeeded(); await locator.screenshot({ path: path.join(OUT, file) }); } catch (e) { notes.push(`no screenshot ${file}: ${e.message.split('\n')[0]}`); }
}

async function checkDrills(tab, where, tag) {
  const drills = tab.locator('.drill');
  const n = await drills.count();
  if (!n) { fail(where, 'no "Write it yourself" questions found'); return; }
  for (let i = 0; i < n; i += 1) {
    const d = drills.nth(i);
    const qid = await d.getAttribute('data-qid');
    const spec = JSON.parse((await d.locator('script.drill-check').textContent()) || '{}');
    const answer = await d.locator('.drill-answer .code.sqlrun pre code').textContent();
    const box = d.locator('.drill-box textarea');
    if (!(await box.count())) { fail(where, `${qid}: no editor`); continue; }
    if ((await box.inputValue()).trim()) fail(where, `${qid}: the editor is not empty`);
    if (await d.locator('details.drill-answer').evaluate((e) => e.open)) fail(where, `${qid}: the answer is open before you try`);
    const verdict = d.locator('.drill-verdict');
    const run = async (sql) => {
      await d.locator('.drill-out').evaluate((e) => e.replaceChildren());
      await box.fill(sql);
      await d.locator('.drill-box button.run-btn').click();
      await verdict.waitFor({ timeout: 120000 });
      return (await verdict.getAttribute('class')) || '';
    };
    const wrong = (spec.wrong || [])[0];
    if (wrong && !/\bfail\b/.test(await run(wrong[1]))) fail(where, `${qid}: the wrong query that "${wrong[0]}" was accepted`);
    if (!/\bpass\b/.test(await run(answer))) fail(where, `${qid}: the book's own answer was not accepted (${(await verdict.textContent()) || 'no verdict'})`);
    if (i === 0) await shot(d, `${tag}-drill-${qid}.png`);
  }
  notes.push(`${where}: ${n} empty-editor questions checked`);
}

async function checkMcq(tab, where, tag) {
  const qs = tab.locator('.mcq');
  const n = await qs.count();
  if (!n) return;
  const q = qs.first();
  const key = await q.getAttribute('data-answer');
  const right = key ? q.locator(`.mcq-opts > li[data-key="${key}"] .mcq-opt, .mcq-opts > li[data-key="${key}"] button`).first() : null;
  if (!right || !(await right.count())) { fail(where, 'the first multiple-choice question has no option buttons'); return; }
  await right.click();
  const fb = q.locator('.mcq-fb');
  if (!(await fb.count()) || !(await fb.isVisible())) { fail(where, 'choosing the right option shows no feedback'); return; }
  const cls = await fb.getAttribute('class');
  if (!/\bok\b/.test(cls || '')) fail(where, 'the right option is marked wrong');
  await shot(q, `${tag}-mcq.png`);
  // The first question is pressed as a reader does it. The others are pressed in the page itself: first a
  // wrong option, then Try again, then the right one.
  const wrong = await qs.evaluateAll((all) => all.slice(1).flatMap((el, i) => {
    const say = (what) => [`multiple-choice question ${i + 2} (${el.getAttribute('data-qid') || 'no id'}): ${what}`];
    const answer = el.getAttribute('data-answer');
    const options = [...el.querySelectorAll('.mcq-opts > li[data-key]')];
    const good = options.find((li) => li.getAttribute('data-key') === answer)?.querySelector('button');
    const bad = options.find((li) => li.getAttribute('data-key') !== answer)?.querySelector('button');
    if (!good || !bad) return say('has no option buttons');
    const feedback = () => { const f = el.querySelector('.mcq-fb'); return f && !f.hidden ? f.className.split(/\s+/) : []; };
    bad.click();
    if (!feedback().includes('no')) return say('a wrong option is not marked wrong');
    const again = [...el.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent));
    if (!again) return say('has no Try again button');
    again.click();
    good.click();
    return feedback().includes('ok') ? [] : say('the right option is marked wrong');
  }));
  for (const what of wrong) fail(where, what);
}

async function checkPlayers(tab, where, tag) {
  const figs = tab.locator('figure[data-player]');
  const n = await figs.count();
  for (let i = 0; i < n; i += 1) {
    const f = figs.nth(i);
    const next = f.locator('[data-zi-next]');
    if (!(await next.count())) { fail(where, `figure ${i + 1} with a player has no Next button`); continue; }
    const before = await f.locator('.say').textContent().catch(() => '');
    await next.click();
    await tab.waitForTimeout(150);
    const after = await f.locator('.say').textContent().catch(() => '');
    if (before === after) fail(where, `figure ${i + 1}: Next did not move to another step`);
    if (i === 0) await shot(f, `${tag}-player.png`);
  }
}

async function checkReveals(tab, where, tag) {
  const decide = tab.locator('.note.decide');
  const n = await decide.count();
  if (n) {
    const open = await decide.evaluateAll((els) => els.filter((e) => e.querySelector('details.reveal')?.open).length);
    if (open) fail(where, `${open} "Decide first" block(s) show the answer before you choose`);
    const first = decide.first();
    const det = first.locator('details.reveal');
    if (await det.count()) {
      await det.locator('summary').click();
      if (!(await det.evaluate((e) => e.open))) fail(where, '"Decide first": pressing the summary does not open the answer');
      await shot(first, `${tag}-decide.png`);
    } else fail(where, 'a "Decide first" block has no hidden answer');
  }
  const cells = tab.locator('table details.reveal');
  const m = await cells.count();
  if (m) {
    const open = await cells.evaluateAll((els) => els.filter((e) => e.open).length);
    if (open) fail(where, `${open} follow-up answer(s) are open before you decide`);
    const c = cells.first();
    await c.locator('summary').click();
    if (!(await c.evaluate((e) => e.open))) fail(where, 'a follow-up answer does not open');
    await shot(c.locator('xpath=ancestor::table[1]'), `${tag}-followups.png`);
  }
  const models = tab.locator('details.model');
  if (await models.count()) {
    const open = await models.evaluateAll((els) => els.filter((e) => e.open).length);
    if (open) fail(where, `${open} model answer(s) are open before you try`);
  }
  return { decide: n, followups: m };
}

async function editorText(task) {
  return task.evaluate((el) => {
    const area = el.querySelector('.lab-work textarea');
    if (area) return area.value;
    const cm = el.querySelector('.lab-work .cm-content');
    if (cm) return cm.innerText;
    return el.querySelector('.lab-work')?.textContent || '';
  });
}

async function checkLab(tab, where, tag, width, needBare) {
  await tab.waitForSelector('.lab-task', { timeout: 30000 });
  const tasks = tab.locator('.lab-task');
  const n = await tasks.count();
  let bare = 0;
  for (let i = 0; i < n; i += 1) {
    const t = tasks.nth(i);
    const kind = await t.getAttribute('data-kind');
    if (!['code', 'sql'].includes(kind)) continue;
    // Before its editor is made (when the task scrolls near), .lab-work shows the starter as text.
    // Read it in one step: the editor can replace the text between two separate reads.
    const given = await t.evaluate((el) => {
      const pre = el.querySelector('.lab-work > pre');
      if (pre) return pre.textContent;
      const area = el.querySelector('.lab-work textarea');
      if (area) return area.value;
      const cm = el.querySelector('.lab-work .cm-content');
      return cm ? cm.innerText : '';
    });
    // A task that gives only the problem has a starter of comments alone.
    const problemOnly = given.trim() !== '' && given.split('\n').every((l) => !l.trim() || /^(\/\/|--|#)/.test(l.trim()));
    if (!problemOnly) continue;
    bare += 1;
    const id = await t.getAttribute('id');
    await t.scrollIntoViewIfNeeded();
    try {
      await t.locator('.lab-editor .cm-content, .lab-editor textarea').first().waitFor({ timeout: 15000 });
    } catch { fail(where, `${id}: the editor did not appear`); continue; }
    if (await t.locator('details.lab-solution').evaluate((e) => e.open).catch(() => false)) fail(where, `${id}: the solution is open before you try`);
    const text = (await editorText(t)).trim();
    const solution = (await t.locator('details.lab-solution pre').first().textContent().catch(() => '')) || '';
    const firstLine = solution.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('//') && !l.startsWith('--')) || '';
    if (text.split('\n').filter((l) => l.trim() && !/^(\/\/|--)/.test(l.trim())).length) fail(where, `${id}: the editor holds code, not only the problem: ${text.slice(0, 120)}`);
    if (firstLine && text.includes(firstLine)) fail(where, `${id}: the editor shows the solution's first line`);
    if (width.name !== 'desktop') continue;
    const check = t.locator('.lab-bar button', { hasText: 'Check my answer' });
    await check.click();
    const v = t.locator('.lab-verdict');
    await v.waitFor({ timeout: 60000 }).catch(() => {});
    const cls = (await v.getAttribute('class').catch(() => '')) || '';
    if (!/is-no/.test(cls)) fail(where, `${id}: checking the empty starter did not fail (${(await v.textContent().catch(() => '')) || 'no verdict'})`);
    if (bare === 1) await shot(t, `${tag}-lab-${id}.png`);
  }
  if (!bare && needBare) fail(where, 'no task that gives only the problem was found');
  return bare;
}

async function checkPage(browser, entry, width) {
  const where = `${entry.file} [${width.name}]`;
  const tag = `${slug(entry.file.replace(/\.html$/, ''))}-${width.name}`;
  const context = await browser.newContext({ viewport: width.viewport, isMobile: width.isMobile, hasTouch: width.hasTouch, reducedMotion: 'reduce' });
  const tab = await context.newPage();
  watch(tab, where);
  const result = { where };
  try {
    await tab.goto(`http://127.0.0.1:${PORT}${PREFIX}${entry.file}`, { waitUntil: 'load', timeout: 60000 });
    await tab.evaluate(() => document.fonts.ready);
    await tab.waitForTimeout(300);
    const wide = width.name === 'phone' ? await overflow(tab) : null;
    if (wide) fail(where, `the page scrolls sideways: ${wide}`);
    // Full page for the new pages; the first screen for the others, whose new parts get their own pictures.
    await tab.screenshot({ path: path.join(OUT, `${tag}.jpg`), fullPage: !!entry.full, type: 'jpeg', quality: 60 });
    if (entry.lab) result.bare = await checkLab(tab, where, tag, width, !!entry.needBare);
    else {
      if (entry.drills && width.name === 'desktop') await checkDrills(tab, where, tag);
      await checkMcq(tab, where, tag);
      await checkPlayers(tab, where, tag);
      Object.assign(result, await checkReveals(tab, where, tag));
    }
    // Opening things must not make the page wider either.
    if (width.name === 'phone') { const after = await overflow(tab); if (after && !wide) fail(where, `after opening its parts the page scrolls sideways: ${after}`); }
  } catch (e) {
    fail(where, `could not finish: ${e.message.split('\n')[0]}`);
  } finally {
    await context.close();
  }
  return result;
}

// The parts that every page shares. This job runs for every change, so a broken menu or
// search cannot go live with the checks green.
async function checkShell(browser) {
  const entry = 'system-design/caching.html';
  const where = `the shell on ${entry}`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const tab = await context.newPage();
  watch(tab, where);
  try {
    await tab.goto(`http://127.0.0.1:${PORT}${PREFIX}${entry}`, { waitUntil: 'load', timeout: 60000 });
    await tab.locator('[data-zi-drawer-open]').first().click();
    await tab.locator('#zi-drawer').waitFor({ state: 'visible', timeout: 5000 });
    if (!(await tab.locator('#zi-drawer a').count())) fail(where, 'the menu has no links');
    await tab.keyboard.press('Escape');
    await tab.locator('#zi-drawer').waitFor({ state: 'hidden', timeout: 5000 });
    // Search over an open menu closes the menu, so that Tab and Escape belong to one of them only.
    await tab.locator('[data-zi-drawer-open]').first().click();
    await tab.locator('#zi-drawer').waitFor({ state: 'visible', timeout: 5000 });
    await tab.keyboard.press('Control+k');
    await tab.locator('#zis-q').waitFor({ state: 'visible', timeout: 15000 });
    if (await tab.locator('#zi-drawer').isVisible()) fail(where, 'the menu stays open under the search');
    await tab.keyboard.press('Escape');
    await tab.locator('#zis-q').waitFor({ state: 'hidden', timeout: 5000 });

    // The box opens once its styles are there, and the other books load only when somebody asks
    // for all of them. Two-letter acronyms are ordinary searches.
    await tab.keyboard.press('/');
    const box = tab.locator('#zis-q');
    await box.waitFor({ state: 'visible', timeout: 15000 });
    await tab.locator('#zis-scope-all').click();
    await tab.waitForFunction(() => window.__zisearch.state.allLoaded, null, { timeout: 60000 });
    for (const query of ['cache', 'AI', 'CI', 'IP', 'scale up', 'UP']) {
      await box.fill(query);
      const found = await tab.locator('#zis-results .zis-row').first()
        .waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
      if (!found) fail(where, `the search finds nothing for "${query}"`);
    }
    await tab.keyboard.press('Escape');

    // The browser's own shortcuts still work while a figure has the focus.
    const taken = await tab.locator('figure[data-player]').first().evaluate((figure) => {
      const target = figure.querySelector('[data-zi-next]');
      const press = (init) => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      };
      return { arrow: press({ key: 'ArrowRight' }), reload: press({ key: 'r', ctrlKey: true }), back: press({ key: 'ArrowLeft', altKey: true }) };
    });
    if (!taken.arrow) fail(where, 'the right arrow does not step a figure');
    if (taken.reload || taken.back) fail(where, 'a figure takes Ctrl+R or Alt+Left from the browser');
  } catch (e) {
    fail(where, `could not finish: ${e.message.split('\n')[0]}`);
  } finally {
    await context.close();
  }
  console.log('page-check: menu, search and figure keys done');
}

function startCompanion() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'companion-'));
  const child = spawn(process.execPath, [path.join(COMPANION, 'solution', 'server.ts')], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`companion did not start: ${log}`)), 30000);
    child.stdout.on('data', () => { if (/WorkSphere on/.test(log)) { clearTimeout(t); resolve({ child, dir, log: () => log }); } });
    child.once('exit', (code) => { clearTimeout(t); reject(new Error(`companion exited ${code}: ${log}`)); });
  });
}

async function checkPasskeys(browser) {
  const base = 'http://localhost:3000';
  let companion;
  try { companion = await startCompanion(); } catch (e) { fail('companion', e.message); return; }
  try {
    for (const width of WIDTHS) {
      // 1. A browser with no passkey support: the page says so instead of failing silently.
      {
        const where = `companion /passkeys, no passkey support [${width.name}]`;
        const context = await browser.newContext({ viewport: width.viewport, isMobile: width.isMobile, hasTouch: width.hasTouch });
        await context.addInitScript(() => { try { delete window.PublicKeyCredential; } catch (e) { window.PublicKeyCredential = undefined; } });
        const tab = await context.newPage();
        watch(tab, where);
        try {
          await tab.goto(`${base}/passkeys`, { waitUntil: 'load' });
          await tab.click('#signin');
          await tab.waitForFunction(() => document.getElementById('out').textContent.trim() !== '', null, { timeout: 10000 });
          notes.push(`${where}: says "${(await tab.textContent('#out')).trim()}"`);
          await tab.screenshot({ path: path.join(OUT, `companion-passkeys-unsupported-${width.name}.png`), fullPage: true });
        } catch (e) { fail(where, `no message: ${e.message.split('\n')[0]}`); } finally { await context.close(); }
      }
      // 2. Supported, but the person cancels or has no passkey: a message, not an uncaught error.
      {
        const where = `companion /passkeys, no passkey used [${width.name}]`;
        const context = await browser.newContext({ viewport: width.viewport, isMobile: width.isMobile, hasTouch: width.hasTouch });
        await context.addInitScript(() => {
          navigator.credentials.get = () => Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError'));
        });
        const tab = await context.newPage();
        watch(tab, where);
        try {
          await tab.goto(`${base}/passkeys`, { waitUntil: 'load' });
          await tab.click('#signin');
          await tab.waitForFunction(() => document.getElementById('out').textContent.trim() !== '', null, { timeout: 10000 });
          notes.push(`${where}: says "${(await tab.textContent('#out')).trim()}"`);
          await tab.screenshot({ path: path.join(OUT, `companion-passkeys-cancelled-${width.name}.png`), fullPage: true });
        } catch (e) { fail(where, `no message: ${e.message.split('\n')[0]}`); } finally { await context.close(); }
      }
    }
    // 3. A virtual authenticator: sign up, add a passkey, sign out, sign in with the passkey.
    {
      const where = 'companion /passkeys, virtual authenticator [desktop]';
      const context = await browser.newContext({ viewport: WIDTHS[0].viewport });
      const tab = await context.newPage();
      watch(tab, where);
      try {
        const cdp = await context.newCDPSession(tab);
        await cdp.send('WebAuthn.enable');
        await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
        await tab.goto(`${base}/signup`, { waitUntil: 'load' });
        await tab.fill('input[name="email"]', 'page-check@example.com');
        await tab.fill('input[name="password"]', 'correct horse battery staple 2026');
        await Promise.all([tab.waitForNavigation(), tab.click('form button')]);
        // Only an account with a confirmed address may add a passkey: open the link from the outbox.
        const outbox = fs.readFileSync(path.join(companion.dir, 'outbox.jsonl'), 'utf8');
        await tab.goto(/http:\/\/localhost:3000\/verify\?token=[\w-]+/.exec(outbox)[0], { waitUntil: 'load' });
        await Promise.all([tab.waitForNavigation(), tab.click('form button')]);
        await tab.goto(`${base}/login`, { waitUntil: 'load' });
        await tab.fill('input[name="email"]', 'page-check@example.com');
        await tab.fill('input[name="password"]', 'correct horse battery staple 2026');
        await Promise.all([tab.waitForURL(`${base}/`), tab.click('form button')]);
        await tab.goto(`${base}/passkeys`, { waitUntil: 'load' });
        await tab.click('#add');
        await tab.waitForFunction(() => document.getElementById('out').textContent.trim() !== '', null, { timeout: 15000 });
        const added = (await tab.textContent('#out')).trim();
        if (added !== 'Passkey added.') fail(where, `adding a passkey said "${added}"`);
        await tab.screenshot({ path: path.join(OUT, 'companion-passkeys-added-desktop.png'), fullPage: true });
        await tab.goto(`${base}/`, { waitUntil: 'load' });
        await Promise.all([tab.waitForNavigation(), tab.click('form[action="/logout"] button')]);
        await tab.goto(`${base}/passkeys`, { waitUntil: 'load' });
        await Promise.all([tab.waitForURL(`${base}/`, { timeout: 15000 }), tab.click('#signin')]);
        const body = await tab.textContent('body');
        if (!/Signed in as page-check@example\.com/.test(body)) fail(where, 'signing in with the passkey did not reach the signed-in page');
        await tab.screenshot({ path: path.join(OUT, 'companion-passkeys-signed-in-desktop.png'), fullPage: true });
        notes.push(`${where}: added a passkey and signed in with it`);
      } catch (e) { fail(where, `could not finish: ${e.message.split('\n')[0]}`); } finally { await context.close(); }
    }
  } finally {
    companion.child.kill();
  }
}

async function main() {
  if (!fs.existsSync(PUBLIC)) throw new Error('public/ does not exist; run node scripts/build-site.mjs first');
  const list = pages().filter((p) => FILTER === '--list' || p.file.includes(FILTER));
  if (FILTER === '--list') { for (const p of list) console.log(p.file, p.drills ? 'drills' : p.lab ? 'lab' : ''); return; }
  const companion = !FILTER || 'companion'.includes(FILTER);
  const shell = !FILTER || 'shell'.includes(FILTER);
  if (!list.length && !companion && !shell) throw new Error(`no page matches "${FILTER}"; --list shows the pages`);
  for (const p of list) if (!fs.existsSync(path.join(PUBLIC, p.file))) fail(p.file, 'missing from public/');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = await import(pathToFileURL(path.join(SITE_TESTS, '@playwright', 'test', 'index.mjs')).href);
  const server = await makeServer();
  const browser = await chromium.launch({ headless: true });
  const counts = { pages: 0, decide: 0, followups: 0, bare: 0 };
  try {
    for (const entry of list) {
      let last = {};
      if (!fs.existsSync(path.join(PUBLIC, entry.file))) continue;
      for (const width of WIDTHS) {
        const r = await checkPage(browser, entry, width);
        if (width.name === 'desktop') last = r;
        counts.pages += 1;
        if (width.name === 'desktop') { counts.decide += r.decide || 0; counts.followups += r.followups || 0; counts.bare += r.bare || 0; }
      }
      console.log(`page-check: ${entry.file} done${last.decide ? `, ${last.decide} decide-first` : ''}${last.followups ? `, ${last.followups} follow-up answers` : ''}${last.bare ? `, ${last.bare} problem-only tasks` : ''}`);
    }
    if (companion) await checkPasskeys(browser);
    if (shell) await checkShell(browser);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  const summary = [
    `page-check: ${counts.pages} page loads, ${counts.decide} "Decide first" blocks, ${counts.followups} hidden follow-up answers, ${counts.bare} problem-only lab tasks`,
    ...notes,
    problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : 'page-check: no problems',
  ].join('\n');
  fs.writeFileSync(path.join(OUT, 'summary.txt'), summary + '\n');
  console.log(`\n${summary}`);
  if (problems.length) process.exitCode = 1;
}

main().catch((err) => { console.error(`page-check: ${err.stack || err.message}`); process.exit(1); });
