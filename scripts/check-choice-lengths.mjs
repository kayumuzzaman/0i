#!/usr/bin/env node
// Choice questions must not give their answer away by length.
// For every quick check (div.mcq), prediction (div.mcq.predict) and design exercise
// (div.exercise[data-best]) in the books' chapter sources:
//   1. the right option is at most 1.15 times as long as the longest wrong one, and
//   2. in each book and each kind, the right option is the strictly longest in at most
//      35% of the questions (chance with four options is about 25%).
// Lengths are characters of the visible option text: tags removed, entities decoded,
// whitespace collapsed, the explanation (<span class="why">, <div class="ex-note">) left out.
// A question that this script cannot read is a problem too, and so is a book without questions
// (System Design has none that count: its design exercises have no best option).
// Usage: node scripts/check-choice-lengths.mjs [--verbose]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const NO_QUESTIONS = new Set(["system-design"]);
const BOOKS = ["system-design", "sql-and-nosql", "authentication-and-security"];
const MAX_RATIO = 1.15;
const MAX_SHARE = 0.35;
const verbose = process.argv.includes("--verbose");

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function visible(html) {
  return html
    .replace(/<span class="why">[\s\S]*?<\/span>/g, "")
    .replace(/<div class="ex-note">[\s\S]*?<\/div>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
      e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? m))
    .replace(/\s+/g, " ")
    .trim();
}

// The list of options that follows an opening tag, up to its closing </ol>.
function optionsAfter(html, from) {
  const start = html.indexOf("<ol", from);
  const end = html.indexOf("</ol>", start);
  if (start < 0 || end < 0) return null;
  const options = new Map();
  for (const m of html.slice(start, end).matchAll(/<li[^>]*data-key="([a-z])"[^>]*>([\s\S]*?)(?=<li[^>]*data-key=|$)/g)) {
    options.set(m[1], visible(m[2].replace(/<\/li>\s*$/, "")).length);
  }
  return options;
}

let problems = 0;
let checked = 0;
for (const book of BOOKS) {
  const dir = join("projects", book, "src", "chapters");
  const groups = { "quick check": [], prediction: [], "design exercise": [] };
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".html")).sort()) {
    const html = readFileSync(join(dir, file), "utf8");
    for (const m of html.matchAll(/<\w+[^>]*\sclass=["']([^"']*)["'][^>]*>/g)) {
      const classes = m[1].split(/\s+/);
      if (!classes.includes("mcq") && !classes.includes("exercise")) continue;
      const attrs = m[0];
      const kind = classes.includes("exercise") ? "design exercise" : classes.includes("predict") ? "prediction" : "quick check";
      // A design exercise without data-best is an open question, with nothing to choose.
      if (kind === "design exercise" && !/data-best=/.test(attrs)) continue;
      const answer = (attrs.match(/data-(?:answer|best)="([a-z])"/) ?? [])[1];
      const options = optionsAfter(html, m.index);
      if (!answer || !options || !options.has(answer) || options.size < 2) {
        problems += 1;
        console.error(`${book}/${file}: cannot read this ${kind} (its answer or its options): ${attrs.slice(0, 120)}`);
        continue;
      }
      checked += 1;
      const right = options.get(answer);
      const wrong = Math.max(...[...options].filter(([k]) => k !== answer).map(([, v]) => v));
      const id = (attrs.match(/id="([^"]+)"/) ?? [])[1] ?? `${file} #${groups[kind].length + 1}`;
      groups[kind].push({ id, longest: right > wrong });
      if (right > MAX_RATIO * wrong) {
        problems += 1;
        console.error(`${book}/${file}: ${kind} ${id}: the answer is ${(right / wrong).toFixed(2)} times the longest wrong option (limit ${MAX_RATIO})`);
      }
    }
  }
  if (!NO_QUESTIONS.has(book) && Object.values(groups).every((list) => list.length === 0)) {
    problems += 1;
    console.error(`${book}: found no questions to check`);
  }
  for (const [kind, list] of Object.entries(groups)) {
    if (list.length === 0) continue;
    const longest = list.filter((q) => q.longest).length;
    const share = longest / list.length;
    if (verbose) console.log(`${book}: ${kind}: answer longest in ${longest} of ${list.length}`);
    if (share > MAX_SHARE) {
      problems += 1;
      console.error(`${book}: the answer is the longest option in ${longest} of ${list.length} ${kind}s (${Math.round(share * 100)}%, limit ${MAX_SHARE * 100}%)`);
    }
  }
}
if (problems > 0) {
  console.error(`check-choice-lengths: ${problems} problem(s)`);
  process.exit(1);
}
console.log(`check-choice-lengths: ${checked} questions, and no answer is given away by its length`);
