// How a SQL task is judged. The same code runs in the page and in scripts/check-labs.mjs.
//
// The reader's SQL and the book's SQL run on the same freshly loaded data, and what they
// produce is compared. With a "variant", both run a second time on data with extra rows, so
// a query that happens to fit the sample data does not pass by luck.
//
// db: { reset(): Promise, exec(sql): Promise<{ kind: 'rows', columns, rows } | { kind: 'ok', note } | { kind: 'error', message, code }> }

export function splitStatements(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === '--') { const end = sql.indexOf('\n', i); const stop = end < 0 ? sql.length : end; cur += sql.slice(i, stop); i = stop; continue; }
    if (two === '/*') { const end = sql.indexOf('*/', i); const stop = end < 0 ? sql.length : end + 2; cur += sql.slice(i, stop); i = stop; continue; }
    if (sql[i] === "'" || sql[i] === '"') { const q = sql[i]; let j = i + 1; while (j < sql.length && sql[j] !== q) j += 1; cur += sql.slice(i, j + 1); i = j + 1; continue; }
    const dollar = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
    if (dollar) { const end = sql.indexOf(dollar[0], i + dollar[0].length); const stop = end < 0 ? sql.length : end + dollar[0].length; cur += sql.slice(i, stop); i = stop; continue; }
    if (sql[i] === ';') { if (bare(cur)) out.push(cur.trim()); cur = ''; i += 1; continue; }
    cur += sql[i]; i += 1;
  }
  if (bare(cur)) out.push(cur.trim());
  return out;
}
const bare = (s) => s.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();

async function outcome(db, task, sql, variant) {
  await db.reset();
  for (const [name, text] of [['before', task.before], ['variant', variant]]) {
    if (!text) continue;
    const r = await db.exec(text);
    if (r.kind === 'error') throw new Error(`the task's own "${name}" SQL failed: ${r.message}`);
  }
  const main = bare(sql) ? await db.exec(sql) : { kind: 'empty' };
  const checks = [];
  if (task.verify && main.kind !== 'empty') {
    await db.exec('ROLLBACK').catch(() => {});
    for (const statement of splitStatements(task.verify)) checks.push({ statement, result: await db.exec(statement) });
  }
  return { main, checks };
}

const cell = (v) => (v === null ? 'NULL' : String(v));
const key = (row) => JSON.stringify(row);
const line = (row) => row.map(cell).join(' | ');

export function compareRows(mine, book, ordered) {
  if (mine.kind === 'empty') return 'There is no SQL to run yet.';
  if (book.kind === 'error') return mine.kind === 'error' ? null : 'PostgreSQL should refuse this, and it was accepted.';
  if (mine.kind === 'error') return mine.message;
  if (book.kind !== 'rows') return null;
  if (mine.kind !== 'rows') return 'This statement returned no table. The task asks for a query that returns rows.';
  if (mine.columns.length !== book.columns.length) return `Expected ${book.columns.length} column${book.columns.length === 1 ? '' : 's'} (${book.columns.join(', ')}), and yours has ${mine.columns.length} (${mine.columns.join(', ')}).`;
  const left = new Map();
  for (const r of book.rows) left.set(key(r), (left.get(key(r)) || 0) + 1);
  const extra = [];
  for (const r of mine.rows) { const k = key(r); if (left.get(k)) left.set(k, left.get(k) - 1); else extra.push(r); }
  const missing = book.rows.filter((r) => { const k = key(r); if (left.get(k)) { left.set(k, left.get(k) - 1); return true; } return false; });
  if (extra.length || missing.length) {
    const parts = [`Expected ${book.rows.length} row${book.rows.length === 1 ? '' : 's'}, yours has ${mine.rows.length}.`];
    if (missing.length) parts.push(`Missing from yours: ${line(missing[0])}${missing.length > 1 ? ` (and ${missing.length - 1} more)` : ''}`);
    if (extra.length) parts.push(`Should not be there: ${line(extra[0])}${extra.length > 1 ? ` (and ${extra.length - 1} more)` : ''}`);
    return parts.join('\n');
  }
  if (ordered) {
    const at = book.rows.findIndex((r, i) => key(r) !== key(mine.rows[i]));
    if (at >= 0) return `The rows are right, but the order is not. Row ${at + 1} should be: ${line(book.rows[at])}`;
  }
  return null;
}

export async function judgeSql(db, task, sql) {
  const results = [];
  let shown = null;
  const rounds = [['on the sample data', '']];
  if (task.variant) rounds.push(['on data with extra rows', task.variant]);
  for (const [name, variant] of rounds) {
    const book = await outcome(db, task, task.solution, variant);
    const mine = await outcome(db, task, sql, variant);
    if (!shown) shown = mine.main;
    if (task.verify) {
      if (mine.main.kind === 'empty' || (mine.main.kind === 'error' && book.main.kind !== 'error')) {
        results.push({ name: `Runs ${name}`, ok: false, message: mine.main.kind === 'empty' ? 'There is no SQL to run yet.' : mine.main.message });
        continue;
      }
      mine.checks.forEach((c, i) => {
        const message = compareRows(c.result, book.checks[i].result, true);
        const label = c.statement.replace(/^\s*--\s*(.*)\n[\s\S]*$/, '$1');
        results.push({ name: `${label === c.statement ? 'Check' : label} (${name})`, ok: message === null, message: message === null ? '' : `${label === c.statement ? `${c.statement}\n` : ''}${message}` });
      });
    } else {
      const message = compareRows(mine.main, book.main, task.ordered);
      results.push({ name: `Right rows ${name}`, ok: message === null, message: message || '' });
    }
  }
  return { ok: results.every((r) => r.ok), results, shown };
}
