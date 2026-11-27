// Opens the same PostgreSQL build the book ships to readers (src/assets/vendor/pglite), seeded with
// the Jhuri shop. Used by tools/results.mjs and tools/sql.mjs. Node 18+, no install step.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = path.join(ROOT, 'src', 'assets', 'vendor', 'pglite');
const gunzip = (name) => zlib.gunzipSync(fs.readFileSync(path.join(VENDOR, name)));

let parts = null;
async function load() {
  if (parts) return parts;
  const { PGlite } = await import(pathToFileURL(path.join(VENDOR, 'index.js')).href);
  parts = {
    PGlite,
    pgliteWasmModule: await WebAssembly.compile(gunzip('pglite.wasm.gz')),
    initdbWasmModule: await WebAssembly.compile(gunzip('initdb.wasm.gz')),
    data: gunzip('pglite.data.gz'),
  };
  return parts;
}

export const seedSql = (db) => fs.readFileSync(path.join(ROOT, 'src', 'data', `${db}.sql`), 'utf8');

// db: "shop" (the seven Jhuri tables) or "big" (shop plus the large tables of the index chapter).
export async function openDb(db = 'shop') {
  const p = await load();
  const pg = await p.PGlite.create({ pgliteWasmModule: p.pgliteWasmModule, initdbWasmModule: p.initdbWasmModule, fsBundle: new Blob([p.data]) });
  await pg.exec(seedSql('shop'));
  if (db === 'big') await pg.exec(seedSql('big'));
  else if (db !== 'shop') throw new Error(`unknown database "${db}" (use "shop" or "big")`);
  const types = await pg.query('SELECT oid FROM pg_type');
  const raw = Object.fromEntries(types.rows.map((r) => [r.oid, (x) => x]));   // every value as PostgreSQL prints it
  return { pg, raw };
}

const NUMERIC = new Set([20, 21, 23, 700, 701, 1700, 26]);
// Runs one block (one or more statements). Returns what the book shows for it.
export async function runBlock(handle, sql) {
  const { pg, raw } = handle;
  try {
    const all = await pg.exec(sql, { rowMode: 'array', parsers: raw });
    const last = [...all].reverse().find((r) => r.fields && r.fields.length) || all[all.length - 1];
    if (!last) return { kind: 'ok', note: 'OK' };
    if (last.fields && last.fields.length) {
      return {
        kind: 'rows',
        columns: last.fields.map((f) => f.name),
        align: last.fields.map((f) => (NUMERIC.has(f.dataTypeID) ? 'r' : '')),
        rows: last.rows.map((row) => row.map((v, i) => (v === null ? null : last.fields[i].dataTypeID === 16 ? (v === 't' || v === true ? 'true' : 'false') : String(v)))),
      };
    }
    const n = last.affectedRows;
    return { kind: 'ok', note: typeof n === 'number' && /^\s*(insert|update|delete|merge)/i.test(lastStatement(sql)) ? `OK, ${n} row${n === 1 ? '' : 's'} affected` : 'OK' };
  } catch (err) {
    try { await pg.exec('ROLLBACK'); } catch (e) { /* not in a transaction */ }
    const detail = err.detail ? `\nDETAIL: ${err.detail}` : '';
    const hint = err.hint ? `\nHINT: ${err.hint}` : '';
    return { kind: 'error', message: `ERROR: ${err.message}${detail}${hint}`, code: err.code || '' };
  }
}
function lastStatement(sql) {
  const parts = sql.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] || '';
}
