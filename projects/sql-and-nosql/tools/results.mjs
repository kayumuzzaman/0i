#!/usr/bin/env node
// Runs every runnable SQL block of a chapter against real PostgreSQL and saves what came back in
// src/results/<slug>.json. The build prints those results; nothing in a result table is typed by hand.
//   node tools/results.mjs joins            one chapter
//   node tools/results.mjs joins,select     several
//   node tools/results.mjs --all            every written chapter
// Blocks of one chapter run in page order on one database per data-run name, so a block sees what
// earlier blocks changed. data-reset="1" starts again from freshly seeded data.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT, openDb, runBlock } from './pg.mjs';

const SRC = path.join(ROOT, 'src');
const arg = process.argv[2];
if (!arg) { console.error('Usage: node tools/results.mjs <slug>[,<slug>] | --all'); process.exit(2); }
const outline = JSON.parse(fs.readFileSync(path.join(SRC, 'outline.json'), 'utf8'));
const all = outline.parts.flatMap((p) => p.chapters.map((c) => c.slug)).filter((s) => fs.existsSync(path.join(SRC, 'chapters', `${s}.html`)));
const slugs = arg === '--all' ? all : arg.split(',').map((s) => s.trim()).filter(Boolean);

const blockHash = (db, reset, src) => createHash('sha1').update(`${db}\n${reset ? 'reset' : ''}\n${src}`).digest('hex').slice(0, 12);
function dedent(code) {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
}
const UNSTABLE = /\b(now\s*\(|current_date|current_timestamp|current_time|localtimestamp|random\s*\(|gen_random_uuid|clock_timestamp|statement_timestamp|transaction_timestamp)/i;

let failed = 0;
fs.mkdirSync(path.join(SRC, 'results'), { recursive: true });
for (const slug of slugs) {
  const file = path.join(SRC, 'chapters', `${slug}.html`);
  if (!fs.existsSync(file)) { console.error(`${slug}: no such chapter`); failed += 1; continue; }
  const html = fs.readFileSync(file, 'utf8');
  const blocks = [];
  for (const m of html.matchAll(/<pre data-lang="([\w-]+)"((?:\s+data-[\w-]+="[^"]*")*)>([\s\S]*?)<\/pre>/g)) {
    const a = Object.fromEntries([...m[2].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
    if (a.run === undefined) continue;
    blocks.push({ a, src: dedent(m[3].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) });
  }
  const dbs = new Map();
  const saved = [];
  let n = 0;
  for (const b of blocks) {
    n += 1;
    const db = b.a.run || 'shop';
    const reset = b.a.reset !== undefined;
    if (reset && dbs.has(db)) { await dbs.get(db).pg.close(); dbs.delete(db); }
    if (!dbs.has(db)) dbs.set(db, await openDb(db));
    const t0 = Date.now();
    const result = await runBlock(dbs.get(db), b.src);
    const ms = Date.now() - t0;
    if (result.kind === 'rows') { result.total = result.rows.length; result.rows = result.rows.slice(0, 200); }
    const first = b.src.split('\n').find((l) => l.trim() && !l.trim().startsWith('--')) || '';
    const wantError = b.a.expect === 'error';
    let status = result.kind === 'rows' ? `${result.total} row(s)` : result.kind === 'ok' ? result.note : result.message.split('\n')[0];
    if ((result.kind === 'error') !== wantError) { failed += 1; status = `PROBLEM: ${wantError ? 'expected an error, but it ran: ' : ''}${status}`; }
    if (UNSTABLE.test(b.src.replace(/--[^\n]*/g, ''))) { failed += 1; status += '  PROBLEM: uses the clock or random(), so readers would see a different result; use fixed dates'; }
    if (/\bbegin\b/i.test(b.src) && !/\b(commit|rollback|end)\b/i.test(b.src)) { failed += 1; status += '  PROBLEM: BEGIN without COMMIT or ROLLBACK in the same block'; }
    if (ms > 4000) status += `  (slow: ${ms} ms)`;
    console.log(`${slug} #${n} [${db}${reset ? ', reset' : ''}] ${first.trim().slice(0, 60)}  ->  ${status}`);
    saved.push({ hash: blockHash(db, reset, b.src), result });
  }
  for (const h of dbs.values()) await h.pg.close();
  const out = path.join(SRC, 'results', `${slug}.json`);
  if (saved.length) fs.writeFileSync(out, JSON.stringify({ engine: 'PostgreSQL 18 (PGlite, src/assets/vendor/pglite)', blocks: saved }, null, 1) + '\n');
  else if (fs.existsSync(out)) fs.rmSync(out);
  console.log(`${slug}: ${saved.length} runnable block(s) saved`);
}
if (failed) { console.error(`\n${failed} problem(s). Fix the blocks marked PROBLEM and run again.`); process.exit(1); }
