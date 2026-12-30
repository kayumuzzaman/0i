#!/usr/bin/env node
// Check every text/background pair in the Field Notebook palette against
// WCAG AA (4.5:1). Values are read from shared/tokens.css, never duplicated
// here, so a token edit is checked on the next run.
//
// Usage: node scripts/contrast.mjs
// Exits non-zero if any pair is below 4.5:1 in either theme.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOKENS = fs.readFileSync(path.join(ROOT, 'shared', 'tokens.css'), 'utf8');
const MIN = 4.5;
const STROKE_MIN = 3;      // figure role strokes on the stage
const HUE_MIN = 40;        // degrees between any two figure role hues
const FIG_ROLES = ['sig', 'store', 'async', 'fault'];
const BOOKS = [
  'ai-engineering',
  'system-design',
  'sql-and-nosql',
  'authentication-and-security',
  'url-to-pixels',
];

// The pairs the design system relies on. paper-2 is included because it is
// the code/figure background; book pairs use --book-ink on --book.
const PAIRS = [];
for (const background of ['paper', 'paper-2', 'card']) {
  for (const foreground of ['ink', 'soft', 'ok', 'warn', 'bad', 'link']) {
    PAIRS.push({ label: `--${foreground} on --${background}`, foreground, background });
  }
}
PAIRS.push({ label: '--go-ink on --go', foreground: 'go-ink', background: 'go' });
// State fills carry text (code-kind chips, callouts), so check their own ink.
for (const state of ['ok', 'warn', 'bad']) {
  PAIRS.push({ label: `--on-${state} on --${state}`, foreground: `on-${state}`, background: state });
}
for (const slug of BOOKS) {
  PAIRS.push({ label: `--book-ink on --book (${slug})`, foreground: 'book-ink', background: 'book', book: slug });
  // Syntax keywords sit on --book inside highlighted "good" code lines.
  PAIRS.push({ label: `--warn on --book (${slug})`, foreground: 'warn', background: 'book', book: slug });
}
// UI2: one syntax palette on one code surface in both themes, plus the new
// sticker fills and the lavender key-idea callout.
for (const name of ['plain', 'comment', 'keyword', 'string', 'number', 'name', 'type', 'function', 'operator', 'punct']) {
  PAIRS.push({ label: `--syn-${name} on --code-bg`, foreground: `syn-${name}`, background: 'code-bg' });
}
for (const tag of ['sand', 'mint', 'violet', 'rose', 'teal']) {
  PAIRS.push({ label: `--tag-${tag}-ink on --tag-${tag}`, foreground: `tag-${tag}-ink`, background: `tag-${tag}` });
}
PAIRS.push({ label: '--ink on --callout', foreground: 'ink', background: 'callout' });
PAIRS.push({ label: '--ink on --tag-mint (brand mark)', foreground: 'ink', background: 'tag-mint' });
// Figure roles carry meaning, so each colour must be visible as a stroke on
// the stage and each -ink label readable on its own tint and on the stage.
// The label on a moving message stands on the filled role colour (book.css, .packet).
for (const background of [...FIG_ROLES.map((role) => `fig-${role}`), 'soft']) {
  PAIRS.push({ label: `--on-fig on --${background} (moving message)`, foreground: 'on-fig', background });
}
for (const role of FIG_ROLES) {
  for (const background of ['paper-2', 'paper']) {
    PAIRS.push({
      label: `--fig-${role} on --${background} (stroke)`,
      foreground: `fig-${role}`, background, min: STROKE_MIN,
    });
  }
  PAIRS.push({
    label: `--fig-${role}-ink on --fig-${role}-tint`,
    foreground: `fig-${role}-ink`, background: `fig-${role}-tint`, min: MIN,
  });
  PAIRS.push({
    label: `--fig-${role}-ink on --paper-2 (stage)`,
    foreground: `fig-${role}-ink`, background: 'paper-2', min: MIN,
  });
}

// Read CSS blocks without matching declarations that belong to a nested
// @media block. Comments are removed first.
function parseBlocks(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks = [];
  const stack = [];
  let selectorStart = 0;
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] === '{') {
      stack.push({ selector: clean.slice(selectorStart, i).trim(), bodyStart: i + 1 });
      selectorStart = i + 1;
    } else if (clean[i] === '}') {
      const frame = stack.pop();
      if (!frame) throw new Error('unbalanced braces in shared/tokens.css');
      blocks.push({ selector: frame.selector, body: clean.slice(frame.bodyStart, i) });
      selectorStart = i + 1;
    }
  }
  if (stack.length) throw new Error('unbalanced braces in shared/tokens.css');
  return blocks;
}

function parseDeclarations(body) {
  const out = {};
  let depth = 0;
  let start = 0;
  function capture(chunk) {
    const match = chunk.trim().match(/^(--[\w-]+)\s*:\s*(.+)$/);
    if (match) out[match[1]] = match[2].trim();
  }
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '{') depth += 1;
    else if (body[i] === '}') depth -= 1;
    else if (body[i] === ';' && depth === 0) {
      capture(body.slice(start, i));
      start = i + 1;
    }
  }
  capture(body.slice(start));
  return out;
}

const blocks = parseBlocks(TOKENS);
function declarations(selectorMatches) {
  const merged = {};
  for (const block of blocks) {
    if (selectorMatches(block.selector)) Object.assign(merged, parseDeclarations(block.body));
  }
  return merged;
}

const light = declarations((selector) => selector === ':root');
const dark = declarations((selector) => selector === ':root[data-theme="dark"]');
const booksLight = Object.fromEntries(BOOKS.map((slug) => [
  slug, declarations((selector) => selector === `:root[data-book="${slug}"]`),
]));
const booksDark = Object.fromEntries(BOOKS.map((slug) => [
  slug, declarations((selector) => selector.includes(`[data-book="${slug}"]`) && selector.includes('[data-theme="dark"]')),
]));

if (!light['--paper'] || !dark['--paper']) {
  throw new Error('could not find light and dark token blocks in shared/tokens.css');
}

function channels(name, tokens) {
  const value = tokens[name];
  if (!value) throw new Error(`missing token ${name}`);
  const hex = value.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (hex) {
    const digits = hex[1].length === 3
      ? hex[1].split('').map((c) => c + c).join('')
      : hex[1];
    return [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16));
  }
  const fn = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  throw new Error(`unsupported colour for ${name}: ${value}`);
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((component) => {
    const value = component / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foregroundName, backgroundName, tokens) {
  const a = luminance(channels(foregroundName, tokens));
  const b = luminance(channels(backgroundName, tokens));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function hue(name, tokens) {
  const [r, g, b] = channels(name, tokens).map((component) => component / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  if (!delta) return 0;
  let h = max === r ? ((g - b) / delta) % 6
    : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  h *= 60;
  return h < 0 ? h + 360 : h;
}

const failures = [];
let checked = 0;

for (const [theme, tokens, bookTokens] of [
  ['light', light, booksLight],
  ['dark', dark, booksDark],
]) {
  console.log(`\n${theme} theme`);
  console.log(`${'pair'.padEnd(52)}${'foreground'.padEnd(12)}${'background'.padEnd(12)}ratio   AA`);
  console.log('-'.repeat(86));
  for (const pair of PAIRS) {
    const scope = pair.book ? { ...tokens, ...bookTokens[pair.book] } : tokens;
    const fg = `--${pair.foreground}`;
    const bg = `--${pair.background}`;
    const ratio = contrast(fg, bg, scope);
    const value = scope[fg];
    const back = scope[bg];
    const threshold = pair.min || MIN;
    const pass = ratio >= threshold;
    if (!pass) failures.push(`${theme}: ${pair.label} = ${ratio.toFixed(2)}:1`);
    checked += 1;
    console.log(
      `${pair.label.padEnd(52)}${String(value).padEnd(12)}${String(back).padEnd(12)}` +
      `${ratio.toFixed(2).padStart(5)}   ${pass ? 'PASS' : 'FAIL'}`,
    );
  }
  // The four figure roles must stay visibly different, not just pass contrast.
  for (let i = 0; i < FIG_ROLES.length; i += 1) {
    for (let j = i + 1; j < FIG_ROLES.length; j += 1) {
      const a = FIG_ROLES[i], b = FIG_ROLES[j];
      const difference = Math.abs(hue(`--fig-${a}`, tokens) - hue(`--fig-${b}`, tokens));
      const separation = Math.min(difference, 360 - difference);
      checked += 1;
      if (separation < HUE_MIN) {
        failures.push(`${theme}: --fig-${a} and --fig-${b} hue difference ${separation.toFixed(1)}° < ${HUE_MIN}°`);
      }
    }
  }
}

console.log(`\nchecked ${checked} pairs against ${MIN}:1`);
if (failures.length) {
  console.error(`${failures.length} pair(s) below AA:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('All pairs meet WCAG AA in both themes.');
