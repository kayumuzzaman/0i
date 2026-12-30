// PostgreSQL (PGlite) for the runnable queries of sqlbox.js. It runs here, away from the page, so that
// a query that never ends can be stopped and the page never freezes.
//   { id, op: 'open', seeds: [sql] }   a new database, filled with these seeds
//   { id, op: 'exec', sql }            runs the SQL
// The answer is { id, result } or { id, error: { message, detail, hint } }.
const here = new URL('./', import.meta.url);

async function part(name) {
  const r = await fetch(new URL(`vendor/pglite/${name}`, here));
  if (!r.ok) throw new Error(`could not load ${name} (${r.status})`);
  const buf = await r.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf; // the server already unpacked it
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let engine = null; // loaded once, then used for every database of this worker
const load = () => (engine ||= (async () => {
  const [{ PGlite }, wasm, initdb, data] = await Promise.all([import('./vendor/pglite/index.js'), part('pglite.wasm.gz'), part('initdb.wasm.gz'), part('pglite.data.gz')]);
  return { PGlite, wasm: await WebAssembly.compile(wasm), initdb: await WebAssembly.compile(initdb), data };
})().catch((e) => { engine = null; throw e; }));

let pg = null; let raw = {};
const ops = {
  async open({ seeds }) {
    const old = pg; pg = null;
    if (old) await old.close().catch(() => {});
    const e = await load();
    const db = await e.PGlite.create({ pgliteWasmModule: e.wasm, initdbWasmModule: e.initdb, fsBundle: new Blob([e.data]) });
    for (const seed of seeds) await db.exec(seed);
    const types = await db.query('SELECT oid FROM pg_type');
    raw = Object.fromEntries(types.rows.map((r) => [r.oid, (x) => x])); // values as PostgreSQL prints them
    pg = db;
    return null;
  },
  async exec({ sql }) {
    const t0 = performance.now();
    const list = await pg.exec(sql, { rowMode: 'array', parsers: raw });
    return { ms: performance.now() - t0, list: list.map((r) => ({ fields: (r.fields || []).map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })), rows: r.rows, affectedRows: r.affectedRows })) };
  },
};

self.addEventListener('message', async ({ data }) => {
  try {
    self.postMessage({ id: data.id, result: await ops[data.op](data) });
  } catch (e) {
    self.postMessage({ id: data.id, error: { message: String((e && e.message) || e), detail: e && e.detail, hint: e && e.hint } });
  }
});
