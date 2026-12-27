// Your working copy lives in work/. This script moves it between checkpoints.
//
//   node scripts/checkpoint.ts start 3   work/ = the finished code with checkpoint 3's functions as TODOs
//                                        (everything from earlier checkpoints is done for you: this is also "catch up")
//   node scripts/checkpoint.ts solve 3   copy checkpoint 3's solution files into work/ (overwrites your version)
//   node scripts/checkpoint.ts files 3   list the files checkpoint 3 asks you to finish
//
// Then run that checkpoint's tests against your copy:  WS_IMPL=work node --test tests/cp3.test.ts
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const [command, n] = process.argv.slice(2);
if (!['start', 'solve', 'files'].includes(command ?? '') || !/^[1-6]$/.test(n ?? '')) {
  console.error('usage: node scripts/checkpoint.ts start|solve|files 1..6');
  process.exit(2);
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const starterDir = join(ROOT, 'starters', `cp${n}`);
const files = walk(starterDir).map((p) => relative(starterDir, p));
const work = join(ROOT, 'work');

if (command === 'files') {
  for (const f of files) console.log(`work/${f}`);
} else if (command === 'start') {
  if (existsSync(work)) rmSync(work, { recursive: true, force: true });
  cpSync(join(ROOT, 'solution'), work, { recursive: true });
  for (const f of files) cpSync(join(starterDir, f), join(work, f));
  console.log(`work/ is ready for checkpoint ${n}. Finish the TODOs in:\n${files.map((f) => `  work/${f}`).join('\n')}`);
  console.log(`Then run: WS_IMPL=work node --test tests/cp${n}.test.ts`);
} else {
  if (!existsSync(work)) { console.error('No work/ yet. Run: node scripts/checkpoint.ts start 1'); process.exit(1); }
  for (const f of files) { mkdirSync(dirname(join(work, f)), { recursive: true }); cpSync(join(ROOT, 'solution', f), join(work, f)); }
  console.log(`Copied the solution of checkpoint ${n} into work/: ${files.join(', ')}`);
}
