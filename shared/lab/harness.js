// The test harness for code and text tasks. The same file runs in three places:
// inside the reader's Web Worker, inside scripts/check-labs.mjs, and nowhere else.
// It has no imports, so the page can hand it to a worker as plain text.
//
// runLab({ setup, code, tests, answer }) takes JavaScript that has already had its
// TypeScript annotations removed. It returns
//   { ok, logs: [string], results: [{ name, ok, message }], error: string | null, line: number | null }

export function show(v, depth = 0) {
  if (typeof v === 'string') return depth ? JSON.stringify(v) : JSON.stringify(v);
  if (typeof v === 'bigint') return `${v}n`;
  if (typeof v === 'function') return `[function ${v.name || 'anonymous'}]`;
  if (v === null || typeof v !== 'object') return Object.is(v, -0) ? '-0' : String(v);
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'Invalid Date' : v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (v instanceof Promise) return 'a Promise (did you forget await?)';
  if (depth > 4) return '…';
  const cut = (list, n) => (list.length > n ? [...list.slice(0, n), `… ${list.length - n} more`] : list);
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return `${v.constructor.name}[${cut(Array.from(v, String), 32).join(', ')}]`;
  if (Array.isArray(v)) return `[${cut(v.map((x) => show(x, depth + 1)), 24).join(', ')}]`;
  if (v instanceof Map) return `Map{${cut([...v].map(([k, x]) => `${show(k, depth + 1)} => ${show(x, depth + 1)}`), 24).join(', ')}}`;
  if (v instanceof Set) return `Set{${cut([...v].map((x) => show(x, depth + 1)), 24).join(', ')}}`;
  const name = v.constructor && v.constructor !== Object ? `${v.constructor.name} ` : '';
  const body = cut(Object.keys(v).map((k) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${show(v[k], depth + 1)}`), 24).join(', ');
  return `${name}{${body ? ` ${body} ` : ''}}`;
}

export function same(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((x) => b.has(x) || [...b].some((y) => same(x, y)));
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && same(v, b.get(k)));
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (ArrayBuffer.isView(a) !== ArrayBuffer.isView(b)) return false;
  // A property set to undefined counts as absent, as it does in JSON.
  const keys = (o) => Object.keys(o).filter((k) => o[k] !== undefined);
  const ka = keys(a); const kb = keys(b);
  if (Array.isArray(a) && a.length !== b.length) return false;
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

class Failed extends Error {}

function makeAssert() {
  const say = (msg, detail) => { throw new Failed(msg ? `${msg}\n${detail}` : detail); };
  const pair = (actual, expected) => `expected  ${show(expected)}\nyours     ${show(actual)}`;
  return {
    ok(value, msg) { if (!value) say(msg, `expected something true, got ${show(value)}`); },
    equal(actual, expected, msg) { if (!Object.is(actual, expected)) say(msg, pair(actual, expected)); },
    notEqual(actual, other, msg) { if (Object.is(actual, other)) say(msg, `did not expect ${show(other)}`); },
    deepEqual(actual, expected, msg) { if (!same(actual, expected)) say(msg, pair(actual, expected)); },
    close(actual, expected, tolerance = 1e-6, msg) {
      if (typeof actual !== 'number' || !(Math.abs(actual - expected) <= tolerance)) say(msg, `${pair(actual, expected)}\nallowed   within ${tolerance}`);
    },
    match(actual, regex, msg) { if (!regex.test(String(actual))) say(msg, `expected text matching ${regex}\nyours     ${show(actual)}`); },
    throws(fn, regex, msg) {
      let threw = null;
      try { fn(); } catch (e) { threw = { e }; }
      if (!threw) say(msg, 'expected this to throw, and it did not');
      if (regex && !regex.test(String((threw.e && threw.e.message) || threw.e))) say(msg, `expected an error matching ${regex}\nyours     ${show(threw.e)}`);
    },
    async rejects(work, regex, msg) {
      let threw = null;
      try { await (typeof work === 'function' ? work() : work); } catch (e) { threw = { e }; }
      if (!threw) say(msg, 'expected this to fail, and it did not');
      if (regex && !regex.test(String((threw.e && threw.e.message) || threw.e))) say(msg, `expected an error matching ${regex}\nyours     ${show(threw.e)}`);
    },
  };
}

// The same seed always gives the same numbers in [0, 1).
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A clock that moves only when a test moves it.
export function fakeClock(start = 0) {
  let t = start;
  return { now: () => t, tick(ms) { t += ms; return t; }, set(ms) { t = ms; return t; } };
}

const lineCount = (s) => s.split('\n').length;

export async function runLab({ setup = '', code = '', tests = '', answer = null }) {
  const logs = [];
  const results = [];
  const cases = [];
  const log = (...args) => { if (logs.length < 200) logs.push(args.map((a) => (typeof a === 'string' ? a : show(a))).join(' ')); };
  const fakeConsole = { log, info: log, debug: log, warn: log, error: log, table: log };
  const test = (name, fn) => { cases.push({ name: String(name), fn }); };
  // Three nested scopes: provided code, then the reader's code, then the tests. The reader may
  // reuse a provided name and a test may use any local name without a clash.
  const head = `"use strict";\n${setup}\n{\n`;
  const middle = answer === null ? code : '';
  const source = `${head}${middle}\n;{\n${tests}\n}}`;
  const firstLine = lineCount(head) - 1;
  const lastLine = firstLine + lineCount(middle);
  const AsyncFunction = (async () => {}).constructor;
  // new Function adds two lines above the body.
  const lineOf = (e) => {
    const stack = String((e && e.stack) || '');
    for (const m of stack.matchAll(/<anonymous>:(\d+):\d+/g)) {
      const n = Number(m[1]) - 2 - firstLine;
      if (n >= 1 && n <= lastLine - firstLine) return n;
    }
    return null;
  };
  const done = (error, line = null) => ({ ok: !error && results.length > 0 && results.every((r) => r.ok), logs, results, error, line });

  let main;
  try {
    main = new AsyncFunction('test', 'assert', 'console', 'seeded', 'fakeClock', 'answer', source);
  } catch (e) {
    return done(`${e.name}: ${e.message}`);
  }
  const assert = makeAssert();
  try {
    await main(test, assert, fakeConsole, seeded, fakeClock, answer);
  } catch (e) {
    return done(show(e), lineOf(e));
  }
  for (const c of cases) {
    try {
      await c.fn();
      results.push({ name: c.name, ok: true, message: '' });
    } catch (e) {
      const at = e instanceof Failed ? null : lineOf(e);
      results.push({ name: c.name, ok: false, message: e instanceof Failed ? e.message : `${show(e)}${at ? `\nat line ${at} of your code` : ''}` });
    }
  }
  if (!cases.length) return done('This task has no tests.');
  return done(null);
}
