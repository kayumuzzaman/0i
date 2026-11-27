#!/usr/bin/env node
// Compare two snapshots produced by scripts/snapshot.mjs.
//
// Usage: node scripts/compare-html.mjs <dirA> <dirB>
// Only *.html files are compared; MANIFEST.txt and non-HTML assets are ignored
// (the snapshots intentionally do not copy non-HTML files).
//
// Prints added, removed and changed pages, and the first differing line of each
// changed page. Exits 0 when identical, 1 otherwise.

import fs from 'node:fs';
import path from 'node:path';

const [a, b] = process.argv.slice(2);
if (!a || !b) {
  console.error('usage: node scripts/compare-html.mjs <dirA> <dirB>');
  process.exit(2);
}
const DIR_A = path.resolve(process.cwd(), a);
const DIR_B = path.resolve(process.cwd(), b);
for (const dir of [DIR_A, DIR_B]) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`compare-html: not a directory: ${dir}`);
    process.exit(2);
  }
}

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return out;
}

const filesA = walk(DIR_A);
const filesB = walk(DIR_B);
const setA = new Set(filesA);
const setB = new Set(filesB);

const added = filesB.filter((f) => !setA.has(f)).sort();
const removed = filesA.filter((f) => !setB.has(f)).sort();
const changed = filesA
  .filter((f) => setB.has(f))
  .filter((f) => !fs.readFileSync(path.join(DIR_A, f)).equals(fs.readFileSync(path.join(DIR_B, f))))
  .sort();

function firstDifference(f) {
  const linesA = fs.readFileSync(path.join(DIR_A, f), 'utf8').split('\n');
  const linesB = fs.readFileSync(path.join(DIR_B, f), 'utf8').split('\n');
  const last = Math.max(linesA.length, linesB.length);
  for (let i = 0; i < last; i += 1) {
    if (linesA[i] !== linesB[i]) {
      const show = (s) => (s === undefined ? '<no line>' : s.slice(0, 240) + (s.length > 240 ? ' …' : ''));
      return `line ${i + 1}\n    A: ${show(linesA[i])}\n    B: ${show(linesB[i])}`;
    }
  }
  return 'unknown (byte difference only)';
}

console.log(`compare-html: ${filesA.length} pages in ${a}, ${filesB.length} pages in ${b}`);
console.log(`added:    ${added.length}`);
for (const f of added) console.log(`  + ${f}`);
console.log(`removed:  ${removed.length}`);
for (const f of removed) console.log(`  - ${f}`);
console.log(`changed:  ${changed.length}`);
for (const f of changed) console.log(`  * ${f}: ${firstDifference(f)}`);

if (added.length || removed.length || changed.length) {
  console.error(`compare-html: DIFFERENT (${added.length} added, ${removed.length} removed, ${changed.length} changed)`);
  process.exit(1);
}
console.log('compare-html: identical HTML');
process.exit(0);
