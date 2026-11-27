#!/usr/bin/env node
// Baseline snapshot: rebuild the site, then take a normalized copy of every
// public/**/*.html page plus a MANIFEST.txt of path + SHA-256.
//
// Usage: node scripts/snapshot.mjs [outDir]
// Default outDir: .baseline/html (resolved from the repository root).
//
// Normalization is deliberately narrow: collapse runs of whitespace and remove
// build-time comments that contain a date or a time. Nothing is reordered.
// Non-HTML files are not copied into the snapshot directory, but they are listed
// in MANIFEST.txt so the manifest covers every file the site build produces
// (463 files at R1, matching `make site`'s `check-site: 463 files checked`).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const arg = process.argv[2];
const OUT = arg
  ? path.resolve(process.cwd(), arg)
  : path.join(ROOT, '.baseline', 'html');

if (OUT === ROOT || OUT === PUBLIC || PUBLIC.startsWith(OUT + path.sep)) {
  console.error(`snapshot: refusing to write into ${OUT} (source tree)`);
  process.exit(1);
}

// Dates and times in comments are build metadata, not page content.
const DATE_TIME = /\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}(?::\d{2})?|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\b/i;

function normalize(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, (comment) => (DATE_TIME.test(comment) ? '' : comment))
    .replace(/\s+/g, ' ')
    .trim();
}

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

console.log('snapshot: rebuilding public/ ...');
const built = spawnSync(process.execPath, ['scripts/build-site.mjs'], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (built.status !== 0) throw new Error('build-site.mjs failed; no snapshot written');

const files = walk(PUBLIC).sort();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const manifest = [];
let htmlCount = 0;
for (const rel of files) {
  const source = path.join(PUBLIC, rel);
  if (rel.endsWith('.html')) {
    const normalized = normalize(fs.readFileSync(source, 'utf8'));
    fs.mkdirSync(path.dirname(path.join(OUT, rel)), { recursive: true });
    fs.writeFileSync(path.join(OUT, rel), normalized);
    manifest.push(`${rel}  ${sha256(normalized)}`);
    htmlCount += 1;
  } else {
    manifest.push(`${rel}  ${sha256(fs.readFileSync(source))}`);
  }
}
manifest.push(`MANIFEST.txt  ${sha256(manifest.join('\n') + '\n')}`);
fs.writeFileSync(path.join(OUT, 'MANIFEST.txt'), manifest.join('\n') + '\n');

console.log(`snapshot: ${htmlCount} normalized HTML pages, ${files.length} manifest entries -> ${OUT}`);
