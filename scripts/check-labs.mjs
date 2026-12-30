#!/usr/bin/env node
// Proves that every lab works before a reader meets it.
//
//   node scripts/check-labs.mjs                      every lab
//   node scripts/check-labs.mjs system-design/dns    one lab or a list of labs
//   node scripts/check-labs.mjs system-design        every lab of a book
//   node scripts/check-labs.mjs --coverage           also fail if a chapter has no lab
//   node scripts/check-labs.mjs --types=<tsc>        also type-check code tasks with this tsc
//   node scripts/check-labs.mjs --answer <lab> <task-id> <file>   run one answer the way the page does
//
// For each code, text and SQL task: the starter must NOT pass, the solution must pass, and every
// "wrong" version (a typical mistake) must be caught. The page uses the same harness, the same
// type stripper and the same PostgreSQL, so what passes here passes there.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BOOKS, VIZ_NAMES, chaptersOf } from './labs.mjs';
import { parseLab, HANDS_ON } from '../shared/lab/format.mjs';
import { stripTypes } from '../shared/lab/vendor/strip-types.js';
import { judgeSql } from '../shared/lab/sql.js';
import { runLab } from '../shared/lab/harness.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TIME_LIMIT = 8000;

// ------------------------------------------------------------ running one answer
let worker = null;
function runJob(job) {
  return new Promise((resolve) => {
    worker ||= new Worker(fileURLToPath(import.meta.url));
    const w = worker;
    const stop = (value) => { clearTimeout(timer); w.off('message', stop); w.off('error', broke); resolve(value); };
    const broke = (e) => { worker = null; stop({ ok: false, logs: [], results: [], error: `the worker failed: ${e.message}` }); };
    const timer = setTimeout(() => { w.terminate(); worker = null; stop({ ok: false, logs: [], results: [], error: `stopped after ${TIME_LIMIT / 1000} s` }); }, TIME_LIMIT);
    w.on('message', stop);
    w.on('error', broke);
    w.postMessage(job);
  });
}

let dbs = {};
async function database(name) {
  if (!dbs[name]) {
    const { openDb, seedSql } = await import(pathToFileURL(path.join(ROOT, 'projects/sql-and-nosql/tools/pg.mjs')).href);
    const { wrapDb } = await import('../shared/lab/db.js');
    const { pg } = await openDb('shop');
    dbs[name] = await wrapDb(pg, name === 'big' ? [seedSql('shop'), seedSql('big')] : [seedSql('shop')]);
  }
  return dbs[name];
}

export async function runAnswer(task, text) {
  if (task.kind === 'sql') {
    const db = await database(task.db);
    try { return await judgeSql(db, task, text); } catch (e) { return { ok: false, logs: [], results: [], error: e.message }; }
  }
  const strip = (s) => (s ? stripTypes(s) : '');
  if (task.kind === 'text') return runJob({ setup: strip(task.setup), tests: strip(task.tests), answer: text });
  let code;
  try { code = stripTypes(text); } catch (e) { return { ok: false, logs: [], results: [], error: `does not parse: ${e.message}` }; }
  return runJob({ setup: strip(task.setup), code, tests: strip(task.tests) });
}
const explain = (r) => [r.error, ...r.results.filter((x) => !x.ok).map((x) => `${x.name}: ${x.message}`)].filter(Boolean).join('\n').split('\n').slice(0, 8).map((l) => `        ${l}`).join('\n');

// ------------------------------------------------------------ writing rules
const BANNED = /\b(genuinely|honestly|straightforward|simply put|obviously|needless to say|leverag(?:e|es|ing)|utiliz(?:e|es|ing)|delve|crucial|robust|seamless|in order to)\b/i;
function proseProblems(lab) {
  const out = [];
  const texts = [['title', lab.title], ['goal', lab.goal], ['intro', lab.intro]];
  for (const t of lab.tasks) {
    texts.push([`#${t.id} title`, t.title], [`#${t.id}`, t.prose], [`#${t.id} why`, t.why], ...t.hints.map((h, i) => [`#${t.id} hint ${i + 1}`, h]));
    for (const o of t.options || []) texts.push([`#${t.id} option`, `${o.text} ${o.why}`]);
    for (const o of t.items || []) texts.push([`#${t.id} item`, `${o.text} ${o.why}`]);
    for (const s of t.steps || []) texts.push([`#${t.id} step`, s]);
  }
  for (const [where, raw] of texts) {
    const s = String(raw).replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
    if (/[—–]/.test(s)) out.push(`${where}: uses a long dash; use a colon, a comma or a new sentence`);
    const b = BANNED.exec(s); if (b) out.push(`${where}: uses the word "${b[0]}"`);
    if (/<\/?[a-z][^>]*>/i.test(s)) out.push(`${where}: contains raw HTML`);
  }
  return out;
}

// ------------------------------------------------------------ anchors a "see:" may point at
const anchorCache = new Map();
function anchors(book, chapter) {
  const key = `${book}/${chapter.slug}`;
  if (!anchorCache.has(key)) {
    const file = book === 'ai-engineering' ? `projects/${book}/${chapter.url}` : book === 'url-to-pixels' ? `projects/${book}/index.html` : `projects/${book}/src/chapters/${chapter.slug}.html`;
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    anchorCache.set(key, new Set([...html.matchAll(/\b(?:id|data-id)="([^"]+)"/g)].map((m) => m[1])));
  }
  return anchorCache.get(key);
}

async function checkLab(id, { typeJobs }) {
  const problems = [];
  const bad = (m) => problems.push(m);
  const [book, slug] = id.split('/');
  const chapter = chaptersOf(book).find((c) => c.slug === slug);
  const file = `labs/${id}.lab.md`;
  if (!chapter) return { problems: [`no chapter "${slug}" in ${book}`], stats: {} };
  let lab;
  try { lab = parseLab(fs.readFileSync(path.join(ROOT, file), 'utf8'), file); } catch (e) { return { problems: [e.message], stats: {} }; }

  if (lab.tasks.length < 3 || lab.tasks.length > 6) bad(`${lab.tasks.length} tasks; a lab has 3 to 6`);
  const hands = lab.tasks.filter((t) => HANDS_ON.has(t.kind)).length;
  if (hands < 2) bad(`${hands} hands-on task(s) (code, text or sql); a lab needs at least 2`);
  if (!(lab.minutes >= 10 && lab.minutes <= 60)) bad(`minutes is ${lab.minutes}; use 10 to 60`);
  if (lab.viz && !VIZ_NAMES.includes(lab.viz)) bad(`unknown viz "${lab.viz}" (${VIZ_NAMES.join(', ')})`);
  proseProblems(lab).forEach(bad);

  let runs = 0; let wrongs = 0;
  for (const t of lab.tasks) {
    const at = `#${t.id}`;
    if (!t.prose) bad(`${at}: no instructions`);
    if (!t.why) bad(`${at}: no "why:"`);
    if (!t.see) bad(`${at}: no "see:" (the id of the chapter section it practises)`);
    else if (!anchors(book, chapter).has(t.see)) bad(`${at}: see: "${t.see}" is not an id in the chapter`);
    if (!HANDS_ON.has(t.kind)) continue;
    if (!t.hints.length) bad(`${at}: a hands-on task needs at least one hint`);
    if (!t.wrong.length) bad(`${at}: add at least one "wrong" version, the mistake a reader is likely to make`);
    const started = await runAnswer(t, t.starter); runs += 1;
    if (started.ok) bad(`${at}: the starter already passes, so there is nothing to do`);
    const solved = await runAnswer(t, t.solution); runs += 1;
    if (!solved.ok) bad(`${at}: the solution does not pass\n${explain(solved)}`);
    if (t.kind !== 'sql' && solved.results.length < 2) bad(`${at}: only ${solved.results.length} test; write at least 2`);
    const again = await runAnswer(t, t.solution);
    if (solved.ok && !again.ok) bad(`${at}: the solution passed once and failed the second time; something is random or depends on the clock`);
    for (const w of t.wrong) {
      const r = await runAnswer(t, w.code); runs += 1; wrongs += 1;
      if (r.ok) bad(`${at}: the mistake "${w.label}" is not caught by the checks`);
      else if (r.error && /does not parse|SyntaxError/.test(r.error)) bad(`${at}: the wrong version "${w.label}" does not even parse: ${r.error}`);
    }
    if (t.kind === 'code') typeJobs.push({ name: `${id}/${t.id}`, source: `${t.setup}\n{\n${t.solution}\n;{\n${t.tests}\n}}\nexport {};\n` });
  }
  return { problems, stats: { tasks: lab.tasks.length, runs, wrongs } };
}

const GLOBALS = `
declare function test(name: string, fn: () => unknown): void;
declare const assert: {
  ok(value: unknown, msg?: string): void; equal(actual: unknown, expected: unknown, msg?: string): void; notEqual(actual: unknown, other: unknown, msg?: string): void;
  deepEqual(actual: unknown, expected: unknown, msg?: string): void; close(actual: number, expected: number, tolerance?: number, msg?: string): void;
  match(actual: unknown, regex: RegExp, msg?: string): void; throws(fn: () => unknown, regex?: RegExp, msg?: string): void; rejects(work: Promise<unknown> | (() => Promise<unknown>), regex?: RegExp, msg?: string): Promise<void>;
};
declare function seeded(seed?: number): () => number;
declare function fakeClock(start?: number): { now(): number; tick(ms: number): number; set(ms: number): number };
declare const answer: string;
`;
function typeCheck(tsc, jobs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-types-'));
  fs.writeFileSync(path.join(dir, 'globals.d.ts'), GLOBALS);
  const names = new Map();
  jobs.forEach((j, i) => { const f = `t${i}.ts`; names.set(f, j.name); fs.writeFileSync(path.join(dir, f), j.source); });
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'es2024', module: 'esnext', lib: ['es2024', 'dom', 'dom.iterable'], strict: true, noEmit: true, skipLibCheck: true, types: [] }, include: ['*.ts'] }));
  const r = spawnSync(tsc, ['-p', dir, '--pretty', 'false'], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  if (r.error) return [`could not run ${tsc}: ${r.error.message}`];
  const found = String(r.stdout).split('\n').filter((l) => /error TS/.test(l));
  // Without a type error the compiler ends with 0. Any other end means that it did not check the labs.
  if (r.status !== 0 && !found.length) return [`${tsc} stopped without a result (${r.signal || `exit ${r.status}`}): ${`${r.stderr}${r.stdout}`.trim().slice(0, 400)}`];
  return found.map((l) => l.replace(/^.*?(t\d+\.ts)\((\d+),\d+\)/, (_m, f, n) => `${names.get(f)} (line ${n} of setup + solution + tests)`));
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--answer') {
    const [, id, taskId, file] = args;
    const lab = parseLab(fs.readFileSync(path.join(ROOT, `labs/${id}.lab.md`), 'utf8'), id);
    const task = lab.tasks.find((t) => t.id === taskId);
    if (!task || !HANDS_ON.has(task.kind)) { console.error(`${id} has no hands-on task "${taskId}"`); process.exit(2); }
    const r = await runAnswer(task, fs.readFileSync(file, 'utf8'));
    for (const x of r.results) console.log(`${x.ok ? 'pass' : 'FAIL'}  ${x.name}${x.ok ? '' : `\n      ${x.message.replace(/\n/g, '\n      ')}`}`);
    if (r.error) console.log(`ERROR ${r.error}`);
    if (r.logs && r.logs.length) console.log(`printed:\n${r.logs.join('\n')}`);
    process.exit(r.ok ? 0 : 1);
  }
  const all = BOOKS.flatMap((b) => chaptersOf(b.slug).map((c) => `${b.slug}/${c.slug}`));
  const exists = (id) => fs.existsSync(path.join(ROOT, `labs/${id}.lab.md`));
  const picked = args.filter((a) => !a.startsWith('--')).map((a) => a.replace(/^labs\//, '').replace(/\.lab\.md$/, '').replace(/\/$/, ''))
    .flatMap((a) => (a.includes('/') ? [a] : fs.readdirSync(path.join(ROOT, 'labs', a)).filter((f) => f.endsWith('.lab.md')).map((f) => `${a}/${f.slice(0, -7)}`)));
  const ids = picked.length ? picked : all.filter(exists);
  const typeJobs = [];
  let failed = 0; const total = { tasks: 0, runs: 0, wrongs: 0 };
  for (const id of ids) {
    if (!exists(id)) { console.error(`✗ ${id}: labs/${id}.lab.md does not exist`); failed += 1; continue; }
    const { problems, stats } = await checkLab(id, { typeJobs });
    for (const k of Object.keys(total)) total[k] += stats[k] || 0;
    if (problems.length) { failed += 1; console.error(`✗ ${id}\n${problems.map((p) => `    ${p}`).join('\n')}`); }
    else if (picked.length) console.log(`✓ ${id}: ${stats.tasks} tasks, ${stats.wrongs} mistakes caught`);
  }
  const tsc = (args.find((a) => a.startsWith('--types=')) || '').slice(8);
  if (tsc) for (const e of typeCheck(tsc, typeJobs)) { failed += 1; console.error(`✗ types: ${e}`); }
  if (!picked.length) {
    // A lab file that matches no chapter would never be published.
    for (const b of BOOKS) {
      const dir = path.join(ROOT, 'labs', b.slug);
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) if (f.endsWith('.lab.md') && !all.includes(`${b.slug}/${f.slice(0, -7)}`)) { failed += 1; console.error(`✗ labs/${b.slug}/${f} matches no chapter`); }
    }
    const missing = all.filter((id) => !exists(id));
    if (missing.length && args.includes('--coverage')) { failed += 1; console.error(`✗ ${missing.length} chapters have no lab:\n${missing.map((m) => `    ${m}`).join('\n')}`); }
  }
  console.log(`check-labs: ${ids.length} labs, ${total.tasks} tasks, ${total.runs} answers run, ${total.wrongs} typical mistakes caught, ${failed} problem(s)`);
  if (worker) await worker.terminate();
  process.exit(failed ? 1 : 0);
}

if (!isMainThread) {
  // A browser worker survives a promise nobody awaited, and Node would exit. Behave like the browser.
  process.on('unhandledRejection', () => {});
  parentPort.on('message', async (job) => parentPort.postMessage(await runLab(job)));
} else await main();
