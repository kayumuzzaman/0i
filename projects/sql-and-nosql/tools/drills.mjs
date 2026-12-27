#!/usr/bin/env node
// Proves that every practice question (<div class="drill">) in the chapters works before a reader meets it:
// an empty editor fails, the book's answer passes (twice, so nothing depends on chance), and every common
// mistake listed with the question is caught. Each answer is judged twice: by shared/lab/sql.js, the judge
// the labs use, and by the copy of it inside src/assets/sqlbox.js that the page runs. They must agree.
//   node tools/drills.mjs                 every chapter
//   node tools/drills.mjs select,joins    some chapters
//   node tools/drills.mjs --answer <qid> <file>   judge your own answer to one question
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { ROOT, openDb, seedSql } from './pg.mjs';

const REPO = path.resolve(ROOT, '..', '..');
const { judgeSql } = await import(pathToFileURL(path.join(REPO, 'shared/lab/sql.js')).href);
const { wrapDb } = await import(pathToFileURL(path.join(REPO, 'shared/lab/db.js')).href);

// The page's judge: run sqlbox.js with a document that has no runnable blocks, which stops after
// it has defined window.RD_JUDGE.
const box = { window: {}, document: { querySelectorAll: () => [], currentScript: null }, location: { protocol: 'http:' }, WebAssembly, DecompressionStream, performance, Promise, Map, JSON, console };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'src/assets/sqlbox.js'), 'utf8'), box);
const pageJudge = box.window.RD_JUDGE;
if (!pageJudge) throw new Error('sqlbox.js did not define window.RD_JUDGE');

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function dedent(code) {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
}
export function drillsOf(slug) {
  const html = fs.readFileSync(path.join(ROOT, 'src/chapters', `${slug}.html`), 'utf8');
  const out = [];
  for (const m of html.matchAll(/<div class="drill"([^>]*)>([\s\S]*?)<\/details>\s*<\/div>/g)) {
    const attrs = m[1];
    const qid = (/data-qid="([^"]+)"/.exec(attrs) || [])[1];
    const spec = /<script type="application\/json" class="drill-check">([\s\S]*?)<\/script>/.exec(m[2]);
    const ans = /<details class="drill-answer">[\s\S]*?<pre data-lang="sql"[^>]*data-run="shop"[^>]*>([\s\S]*?)<\/pre>/.exec(m[2]);
    const q = /<p class="drill-q">([\s\S]*?)<\/p>/.exec(m[2]);
    out.push({ slug, qid, ordered: /data-ordered/.test(attrs), spec: spec ? JSON.parse(spec[1]) : null, solution: ans ? dedent(decode(ans[1])) : null, question: q ? q[1] : '' });
  }
  return out;
}

const outline = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/outline.json'), 'utf8'));
const written = outline.parts.flatMap((p) => p.chapters.map((c) => c.slug)).filter((s) => fs.existsSync(path.join(ROOT, 'src/chapters', `${s}.html`)));
const args = process.argv.slice(2);
const { pg } = await openDb('shop');
const db = await wrapDb(pg, [seedSql('shop')]);
const taskOf = (d) => ({ kind: 'sql', solution: d.solution, ordered: d.ordered, variant: d.spec.variant || '', before: d.spec.before || '', verify: d.spec.verify || '', wrong: d.spec.wrong || [] });

if (args[0] === '--answer') {
  const d = written.flatMap(drillsOf).find((x) => x.qid === args[1]);
  if (!d) { console.error(`no practice question ${args[1]}`); process.exit(2); }
  const r = await pageJudge.judge(db, taskOf(d), fs.readFileSync(args[2], 'utf8'));
  for (const x of r.results) console.log(`${x.ok ? 'pass' : 'FAIL'}  ${x.name}${x.ok ? '' : `\n      ${x.message.replace(/\n/g, '\n      ')}`}`);
  if (!r.ok) { const m = await pageJudge.sameAsMistake(db, taskOf(d), r.mains); if (m) console.log(`hint: the rows a common mistake gives: ${m}`); }
  await pg.close();
  process.exit(r.ok ? 0 : 1);
}

const slugs = args.length ? args[0].split(',') : written;
let problems = 0; let count = 0; let runs = 0;
const seen = new Set();
const bad = (d, msg) => { problems += 1; console.error(`✗ ${d.slug} ${d.qid || '(no qid)'}: ${msg}`); };
async function both(task, sql) {
  const a = await judgeSql(db, task, sql);
  const b = await pageJudge.judge(db, task, sql);
  runs += 2;
  if (a.ok !== b.ok || a.results.map((x) => x.ok).join() !== b.results.map((x) => x.ok).join()) throw new Error('the page judge and the lab judge disagree');
  return a;
}
for (const slug of slugs) {
  const list = drillsOf(slug);
  for (const d of list) {
    count += 1;
    if (!d.qid || !d.qid.startsWith(`${slug}-d`)) bad(d, 'data-qid must be <slug>-d<n>');
    if (seen.has(d.qid)) bad(d, 'data-qid used twice'); seen.add(d.qid);
    if (!d.spec) { bad(d, 'no <script type="application/json" class="drill-check">'); continue; }
    if (!d.solution) { bad(d, 'no runnable answer inside <details class="drill-answer">'); continue; }
    const task = taskOf(d);
    if (!task.wrong.length) bad(d, 'list at least one common mistake under "wrong"');
    try {
      const empty = await both(task, '-- write your query here\n');
      if (empty.ok) bad(d, 'an empty editor passes');
      const s1 = await both(task, task.solution);
      const s2 = await both(task, task.solution);
      if (!s1.ok) bad(d, `the answer does not pass: ${s1.results.filter((x) => !x.ok).map((x) => x.message).join(' / ')}`);
      if (s1.ok && !s2.ok) bad(d, 'the answer passed once and failed the second time');
      for (const [label, sql] of task.wrong) {
        if (/\.\s*$/.test(label)) bad(d, `mistake label ends with a full stop: ${label}`);
        const r = await both(task, sql);
        if (r.ok) bad(d, `the mistake "${label}" is not caught`);
        else if (r.results.some((x) => /syntax error/.test(x.message))) bad(d, `the mistake "${label}" does not parse`);
        if (!task.verify && r.shown && r.shown.kind === 'rows') {
          const hint = await pageJudge.sameAsMistake(db, task, (await pageJudge.judge(db, task, sql)).mains);
          if (hint === null) bad(d, `the mistake "${label}" is not recognized as itself`);
        }
      }
    } catch (e) { bad(d, e.message); }
  }
  console.log(`${slug}: ${list.length} practice question(s)`);
}
await pg.close();
console.log(`drills: ${count} questions, ${runs} judged runs, ${problems} problem(s)`);
process.exit(problems ? 1 : 0);
