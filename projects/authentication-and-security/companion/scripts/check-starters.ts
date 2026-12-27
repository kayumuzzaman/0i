// For maintainers: proves that every checkpoint works the way the README promises.
// For each checkpoint N: the solution passes tests/cpN.test.ts, and the starter state (start N) fails it.
//
//   node scripts/check-starters.ts
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

function run(impl: string, n: number): { ok: boolean; summary: string } {
  const r = spawnSync(process.execPath, ['--test', `tests/cp${n}.test.ts`], { cwd: ROOT, env: { ...process.env, WS_IMPL: impl }, encoding: 'utf8' });
  const pass = /# pass (\d+)/.exec(r.stdout)?.[1] ?? '0';
  const fail = /# fail (\d+)/.exec(r.stdout)?.[1] ?? '?';
  return { ok: r.status === 0, summary: `${pass} passed, ${fail} failed` };
}

let problems = 0;
const tmpRoot = mkdtempSync(join(ROOT, '.starter-check-'));
try {
  for (let n = 1; n <= 6; n += 1) {
    const solved = run('solution', n);
    const name = relative(ROOT, join(tmpRoot, `cp${n}`));
    cpSync(join(ROOT, 'solution'), join(ROOT, name), { recursive: true });
    const starter = join(ROOT, 'starters', `cp${n}`);
    for (const f of walk(starter)) cpSync(f, join(ROOT, name, relative(starter, f)));
    const started = run(name, n);
    const good = solved.ok && !started.ok;
    if (!good) problems += 1;
    console.log(`${good ? '✓' : '✗'} checkpoint ${n}: solution ${solved.summary}; starter ${started.summary}`);
  }
} finally { rmSync(tmpRoot, { recursive: true, force: true }); }
process.exit(problems ? 1 : 0);
