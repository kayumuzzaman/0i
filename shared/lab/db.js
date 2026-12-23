// Opens the SQL book's own PostgreSQL (PGlite, WebAssembly) inside a lab page.
// The engine and the sample data are the files the SQL and NoSQL book already publishes.

const BOOK = new URL('../../sql-and-nosql/assets/', import.meta.url);

async function part(name) {
  const r = await fetch(new URL(`vendor/pglite/${name}`, BOOK));
  if (!r.ok) throw new Error(`could not load ${name} (${r.status})`);
  const buf = await r.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf; // the server already unpacked it
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

async function text(path) {
  const r = await fetch(new URL(path, BOOK));
  if (!r.ok) throw new Error(`could not load ${path} (${r.status})`);
  return r.text();
}

// Wraps a PGlite instance in the small interface shared/lab/sql.js expects.
export async function wrapDb(pg, seeds) {
  const types = await pg.query('SELECT oid FROM pg_type');
  const raw = Object.fromEntries(types.rows.map((r) => [r.oid, (x) => x])); // values as PostgreSQL prints them
  const db = {
    async reset() {
      await pg.exec('ROLLBACK').catch(() => {});
      await pg.exec('DISCARD ALL').catch(() => {});
      const others = await pg.query("SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname NOT IN ('public', 'information_schema')");
      for (const s of others.rows) await pg.exec(`DROP SCHEMA "${s.nspname}" CASCADE`);
      await pg.exec('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
      for (const seed of seeds) await pg.exec(seed);
    },
    async exec(sql) {
      try {
        const all = await pg.exec(sql, { rowMode: 'array', parsers: raw });
        const last = [...all].reverse().find((r) => r.fields && r.fields.length);
        if (!last) {
          const n = all.length ? all[all.length - 1].affectedRows : 0;
          return { kind: 'ok', note: n ? `OK, ${n} row${n === 1 ? '' : 's'} affected` : 'OK' };
        }
        return {
          kind: 'rows',
          columns: last.fields.map((f) => f.name),
          rows: last.rows.map((row) => row.map((v, i) => (v === null ? null : last.fields[i].dataTypeID === 16 ? (v === 't' || v === true ? 'true' : 'false') : String(v)))),
        };
      } catch (err) {
        await pg.exec('ROLLBACK').catch(() => {});
        return { kind: 'error', code: err.code || '', message: `ERROR: ${err.message}${err.detail ? `\nDETAIL: ${err.detail}` : ''}${err.hint ? `\nHINT: ${err.hint}` : ''}` };
      }
    },
  };
  await db.reset();
  return db;
}

const open = {};
export function openDb(name) {
  if (!open[name]) {
    open[name] = (async () => {
      const [mod, wasm, initdb, data, shop, big] = await Promise.all([
        import(new URL('vendor/pglite/index.js', BOOK)), part('pglite.wasm.gz'), part('initdb.wasm.gz'), part('pglite.data.gz'),
        text('data/shop.sql'), name === 'big' ? text('data/big.sql') : '',
      ]);
      const pg = await mod.PGlite.create({
        pgliteWasmModule: await WebAssembly.compile(wasm), initdbWasmModule: await WebAssembly.compile(initdb), fsBundle: new Blob([data]),
      });
      return wrapDb(pg, [shop, big].filter(Boolean));
    })();
    open[name].catch(() => { delete open[name]; });
  }
  return open[name];
}
