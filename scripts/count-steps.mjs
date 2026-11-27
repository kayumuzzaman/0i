#!/usr/bin/env node
// Count the steps and captions of every playable figure in a tree of built
// HTML pages. Used by the D3 review to prove no figure lost a step or a
// caption when the Field Notebook stage/step-panel layout was applied.
//
// Usage: node scripts/count-steps.mjs <dirA> [dirB]
//   one directory: print the table and the totals;
//   two directories: compare figure by figure and exit non-zero on a change.
//
// The counts come from the built HTML, not from the running player, so they
// are identical with JavaScript off. `.baseline/html` (from snapshot.mjs) and
// a fresh `public/` tree can be compared directly.

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.length !== 1 && args.length !== 2) {
  console.error('usage: node scripts/count-steps.mjs <dirA> [dirB]');
  process.exit(2);
}
const dirs = args.map((d) => path.resolve(d));
for (const dir of dirs) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`not a directory: ${dir}`);
}

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) out.push(full);
  }
  return out.sort();
}

function scan(dir) {
  const found = new Map();
  const files = walk(dir);
  for (const file of files) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    const html = fs.readFileSync(file, 'utf8');
    const figureRe = /<figure\b([^>]*)>([\s\S]*?)<\/figure>/g;
    let m;
    while ((m = figureRe.exec(html)) !== null) {
      const attrs = m[1];
      if (!/\bdata-player\b/.test(attrs)) continue;
      const idm = attrs.match(/\bid="([^"]+)"/);
      const id = idm ? idm[1] : '(no id)';
      const body = m[2];
      const lists = [...body.matchAll(/<ol class="steps"[^>]*>([\s\S]*?)<\/ol>/g)];
      const steps = lists.reduce((sum, list) => sum + (list[1].match(/<li\b/g) || []).length, 0);
      const marks = new Set([...body.matchAll(/\bdata-s="(\d+)"/g)].map((x) => x[1]));
      const captions = (body.match(/<figcaption\b/g) || []).length;
      const scenes = (body.match(/<ol class="steps"[^>]*\bdata-scene=/g) || []).length;
      found.set(`${rel}|${id}`, {
        rel, id, steps, marks: marks.size, lists: lists.length, scenes, captions,
      });
    }
  }
  return found;
}

const label = (f) => `${f.rel} ${f.id}  steps=${f.steps} marks=${f.marks} lists=${f.lists} scenes=${f.scenes} captions=${f.captions}`;
const maps = dirs.map(scan);

if (maps.length === 1) {
  const all = [...maps[0].values()];
  console.log(`count-steps: ${all.length} playable figures in ${dirs[0]}`);
  for (const f of all) console.log(`  ${label(f)}`);
  const sum = (key) => all.reduce((n, f) => n + f[key], 0);
  console.log(`count-steps: total steps=${sum('steps')} marks=${sum('marks')} lists=${sum('lists')} scenes=${sum('scenes')} captions=${sum('captions')}`);
  process.exit(0);
}

const keys = [...new Set([...maps[0].keys(), ...maps[1].keys()])].sort();
let differences = 0;
for (const key of keys) {
  const a = maps[0].get(key);
  const b = maps[1].get(key);
  if (!a || !b) {
    console.log(`DIFF missing in ${!a ? dirs[0] : dirs[1]}: ${key}`);
    differences += 1;
    continue;
  }
  for (const field of ['steps', 'marks', 'lists', 'scenes', 'captions']) {
    if (a[field] !== b[field]) {
      console.log(`DIFF ${key} ${field}: ${a[field]} -> ${b[field]}`);
      differences += 1;
    }
  }
}
const total = (map, field) => [...map.values()].reduce((n, f) => n + f[field], 0);
for (const field of ['steps', 'marks', 'lists', 'scenes', 'captions']) {
  const a = total(maps[0], field), b = total(maps[1], field);
  if (a !== b) { console.log(`DIFF totals ${field}: ${a} -> ${b}`); differences += 1; }
}
if (differences) {
  console.log(`count-steps: ${differences} difference(s) — a figure lost a step, a scene or a caption.`);
  process.exit(1);
}
console.log(`count-steps: ${keys.length} playable figures, all step/scene/caption counts identical.`);
console.log(`  totals: steps=${total(maps[0], 'steps')} marks=${total(maps[0], 'marks')} lists=${total(maps[0], 'lists')} scenes=${total(maps[0], 'scenes')} captions=${total(maps[0], 'captions')}`);
