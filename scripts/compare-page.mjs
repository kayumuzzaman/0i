#!/usr/bin/env node
// Build a side-by-side HTML contact sheet for two screenshot folders.
//
// Usage: node scripts/compare-page.mjs <beforeDir> <afterDir> <out.html>
//
// Used for the redesign review, e.g.
//   node scripts/compare-page.mjs .baseline/screens /tmp/after-screens /tmp/compare.html
// Images are linked relatively, so the report works when opened from disk.
// Files present in only one folder are listed as missing, not silently dropped.

import fs from 'node:fs';
import path from 'node:path';

const [beforeArg, afterArg, outArg] = process.argv.slice(2);
if (!beforeArg || !afterArg || !outArg) {
  console.error('usage: node scripts/compare-page.mjs <beforeDir> <afterDir> <out.html>');
  process.exit(1);
}
const beforeDir = path.resolve(beforeArg);
const afterDir = path.resolve(afterArg);
const outFile = path.resolve(outArg);
for (const dir of [beforeDir, afterDir]) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`not a directory: ${dir}`);
}
const pngs = (dir) => fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png')).sort();
const before = pngs(beforeDir);
const after = pngs(afterDir);
const missingAfter = before.filter((f) => !after.includes(f));
const missingBefore = after.filter((f) => !before.includes(f));
const pairs = before.filter((f) => after.includes(f));
const rel = (dir, file) => path.relative(path.dirname(outFile), path.join(dir, file)).split(path.sep).join('/');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const cards = pairs.map((file) => `  <figure class="pair">
    <div class="shot"><img src="${esc(rel(beforeDir, file))}" alt="Before: ${esc(file)}"></div>
    <div class="shot"><img src="${esc(rel(afterDir, file))}" alt="After: ${esc(file)}"></div>
    <figcaption>${esc(file)}</figcaption>
  </figure>`).join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Before / after — Field Notebook</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 1.5rem; font: 14px/1.5 system-ui, sans-serif; background: #f4ebe0; color: #1d1b18; }
  h1 { font-size: 1.4rem; margin: 0 0 .3rem; }
  p.note { margin: 0 0 1.5rem; color: #6b655d; }
  .grid { display: grid; gap: 1.5rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 46rem), 1fr)); }
  .pair { margin: 0; padding: .75rem; border: 1px solid #d9cebf; border-radius: 12px; background: #f9f2e8; }
  .pair .shot { min-width: 0; overflow: hidden; }
  .pair .shot img { display: block; width: 100%; height: auto; border: 1px solid #d9cebf; }
  .pair figcaption { margin-top: .6rem; font-family: ui-monospace, monospace; font-size: 12px; overflow-wrap: anywhere; }
  .pair:nth-child(odd) .shot:nth-child(1) img { border-color: #b9ad9c; }
  .missing { margin-top: 2rem; padding: 1rem; border: 1px solid #a33a2c; border-radius: 8px; }
  @media (max-width: 760px) { body { padding: .6rem; } }
</style>
</head>
<body>
<h1>Before / after: ${esc(path.basename(beforeDir))} → ${esc(path.basename(afterDir))}</h1>
<p class="note">${pairs.length} matching screenshots. Left: baseline. Right: current build.</p>
<div class="grid">
${cards}
</div>
${missingAfter.length || missingBefore.length ? `<div class="missing"><b>Unmatched files (${missingAfter.length + missingBefore.length})</b>${missingAfter.length ? `<p>Only before: ${missingAfter.map(esc).join(', ')}</p>` : ''}${missingBefore.length ? `<p>Only after: ${missingBefore.map(esc).join(', ')}</p>` : ''}</div>` : ''}
</body>
</html>
`;
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
console.log(`compare-page: ${pairs.length} pairs -> ${outFile}`);
if (missingAfter.length || missingBefore.length) {
  console.log(`compare-page: ${missingAfter.length} only in before, ${missingBefore.length} only in after (listed in the report)`);
}
