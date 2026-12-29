#!/usr/bin/env node
// Copies every code block that names a file (<pre ... data-file="path">) out of the chapters and
// pages into one folder, so CI runs exactly the code the book shows.
//
//   node tools/extract-code.mjs run/extracted
//
// The code is decoded and dedented the way packages/book-kit/build.mjs does before it highlights a
// block. Put the folder inside run/, so that imports of the drivers resolve to run/node_modules.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || 'run/extracted');

function dedent(code) {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
}
const decode = (code) => code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const written = new Map();
for (const folder of ['src/chapters', 'src/pages']) {
  for (const name of readdirSync(join(root, folder)).filter((n) => n.endsWith('.html')).sort()) {
    const html = readFileSync(join(root, folder, name), 'utf8');
    for (const m of html.matchAll(/<pre data-lang="([\w-]+)"((?:\s+data-[\w-]+="[^"]*")*)>([\s\S]*?)<\/pre>/g)) {
      const a = Object.fromEntries([...m[2].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
      if (!a.file) continue;
      if (a.file.startsWith('/') || a.file.split('/').includes('..')) throw new Error(`${name}: bad data-file ${a.file}`);
      if (written.has(a.file)) throw new Error(`${name}: ${a.file} is also written by ${written.get(a.file)}`);
      const target = join(out, a.file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, `${dedent(decode(m[3]))}\n`);
      written.set(a.file, name);
    }
  }
}
if (written.size === 0) throw new Error('no blocks with data-file');
for (const [file, from] of written) console.log(`${file}  <-  ${from}`);
