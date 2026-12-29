#!/usr/bin/env node
// Copies the Next.js code of one option in src/chapters/nextjs-login.html into a scratch app,
// so CI type-checks and builds exactly what the page shows.
//
//   node tools/nextjs-extract.mjs <authjs|better-auth|openid-client> <dir>
//
// Each block to copy is a <pre data-file="path/in/the/app" data-app="option ...">. The code is
// decoded and dedented the way packages/book-kit/build.mjs does before it highlights a block.
// <dir> gets the scaffold in tools/nextjs-check/ first (package.json, tsconfig.json, app/).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [app, out] = process.argv.slice(2);
const APPS = ['authjs', 'better-auth', 'openid-client'];
if (!APPS.includes(app) || !out) {
  console.error(`usage: nextjs-extract.mjs <${APPS.join('|')}> <dir>`);
  process.exit(2);
}

function dedent(code) {
  const lines = code.replace(/^\n+|\s+$/g, '').split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join('\n');
}
const decode = (code) => code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const html = readFileSync(join(here, '../src/chapters/nextjs-login.html'), 'utf8');
const dir = resolve(out);
// Keep node_modules between options; replace everything the previous option wrote.
for (const p of ['app', 'lib', 'auth.ts', 'proxy.ts', '.next', 'next-env.d.ts']) rmSync(join(dir, p), { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
cpSync(join(here, 'nextjs-check'), dir, { recursive: true });

const written = [];
for (const m of html.matchAll(/<pre data-lang="([\w-]+)"((?:\s+data-[\w-]+="[^"]*")*)>([\s\S]*?)<\/pre>/g)) {
  const a = Object.fromEntries([...m[2].matchAll(/data-([\w-]+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
  if (!a.file || !(a.app || '').split(/\s+/).includes(app)) continue;
  if (a.file.startsWith('/') || a.file.split('/').includes('..')) throw new Error(`bad data-file: ${a.file}`);
  if (written.includes(a.file)) throw new Error(`${app}: two blocks write ${a.file}`);
  const target = join(dir, a.file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${dedent(decode(m[3]))}\n`);
  written.push(a.file);
}
if (written.length === 0) throw new Error(`no blocks for ${app}`);
console.log(`${app}: ${written.join(', ')}`);
