#!/usr/bin/env node
// Try a query against the Jhuri data before putting it in a chapter. Prints what the book would show.
//   node tools/sql.mjs "SELECT name, city FROM customers LIMIT 3"
//   node tools/sql.mjs --db big "EXPLAIN SELECT * FROM big_orders WHERE customer_id = 42"
//   node tools/sql.mjs -f /tmp/try.sql          several blocks separated by a line containing only ----
import fs from 'node:fs';
import { openDb, runBlock } from './pg.mjs';
const args = process.argv.slice(2);
let db = 'shop';
if (args[0] === '--db') { db = args[1]; args.splice(0, 2); }
const text = args[0] === '-f' ? fs.readFileSync(args[1], 'utf8') : args.join(' ');
if (!text.trim()) { console.error('Usage: node tools/sql.mjs [--db shop|big] "SQL" | -f file.sql'); process.exit(2); }
const h = await openDb(db);
for (const block of text.split(/^----\s*$/m).map((b) => b.trim()).filter(Boolean)) {
  const r = await runBlock(h, block);
  if (text.includes('----')) console.log(`\n> ${block.split('\n')[0]}${block.includes('\n') ? ' …' : ''}`);
  if (r.kind === 'error') console.log(r.message);
  else if (r.kind === 'ok') console.log(r.note);
  else {
    const cells = [r.columns, ...r.rows.map((row) => row.map((v) => (v === null ? 'NULL' : v)))];
    const w = r.columns.map((_, i) => Math.max(...cells.map((row) => String(row[i]).length)));
    cells.forEach((row, ri) => {
      console.log(row.map((v, i) => (r.align[i] ? String(v).padStart(w[i]) : String(v).padEnd(w[i]))).join(' | '));
      if (ri === 0) console.log(w.map((n) => '-'.repeat(n)).join('-+-'));
    });
    console.log(`(${r.rows.length} row${r.rows.length === 1 ? '' : 's'})`);
  }
}
await h.pg.close();
