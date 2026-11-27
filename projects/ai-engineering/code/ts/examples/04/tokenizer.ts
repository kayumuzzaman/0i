// The chapter's teaching tokenizer: byte-level BPE over the shipped vocabulary.
// It is not any provider's tokenizer. Run from code/ts: pnpm exec tsx examples/04/tokenizer.ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const VOCAB_FILE = new URL(
  "../../../../assets/data/chapter04-vocab.js",
  import.meta.url,
);
const PREFIX = "window.CHAPTER04_VOCAB = ";

export type Vocab = {
  name: string;
  provenance: string;
  pattern: string;
  merges: [number, number][];
  corpus: string;
};

export function loadVocab(): Vocab {
  for (const line of readFileSync(VOCAB_FILE, "utf8").split("\n")) {
    if (line.startsWith(PREFIX)) {
      return JSON.parse(line.slice(PREFIX.length).replace(/;$/, "")) as Vocab;
    }
  }
  throw new Error(`no vocabulary in ${fileURLToPath(VOCAB_FILE)}`);
}

const encoder = new TextEncoder();

// #region merge
export function encodeChunk(
  bytes: number[],
  ranks: Map<string, number>,
): number[] {
  let ids = [...bytes];
  while (ids.length > 1) {
    // Find the adjacent pair that was learned earliest (the lowest rank).
    let rank = Number.POSITIVE_INFINITY;
    for (let i = 0; i + 1 < ids.length; i++) {
      rank = Math.min(rank, ranks.get(`${ids[i]},${ids[i + 1]}`) ?? rank);
    }
    if (rank === Number.POSITIVE_INFINITY) break; // no learned pair is left
    const merged: number[] = [];
    for (let i = 0; i < ids.length; i++) {
      const pair = `${ids[i]},${ids[i + 1]}`;
      if (i + 1 < ids.length && ranks.get(pair) === rank) {
        merged.push(256 + rank); // merge number r is token id 256 + r
        i++;
      } else {
        merged.push(ids[i] as number);
      }
    }
    ids = merged;
  }
  return ids;
}
// #endregion merge

type State = {
  ranks: Map<string, number>;
  pattern: RegExp;
  chunks: Map<string, number[]>;
};
const states = new WeakMap<Vocab, State>();

function state(vocab: Vocab): State {
  let found = states.get(vocab);
  if (!found) {
    found = {
      ranks: new Map(vocab.merges.map(([a, b], r) => [`${a},${b}`, r])),
      // The u flag matches whole code points, like Python's re on str.
      pattern: new RegExp(vocab.pattern, "gu"),
      chunks: new Map(),
    };
    states.set(vocab, found);
  }
  return found;
}

export function encode(text: string, vocab: Vocab): number[] {
  if (typeof text !== "string") throw new TypeError("text must be a string");
  const { ranks, pattern, chunks } = state(vocab);
  const ids: number[] = [];
  for (const [chunk] of text.matchAll(pattern)) {
    let cached = chunks.get(chunk);
    if (!cached) {
      // TextEncoder writes a lone surrogate as U+FFFD.
      cached = encodeChunk([...encoder.encode(chunk)], ranks);
      chunks.set(chunk, cached);
    }
    for (const id of cached) ids.push(id);
  }
  return ids;
}

export function countTokens(text: string, vocab: Vocab): number {
  return encode(text, vocab).length;
}

export function tokenBytes(token: number, vocab: Vocab): number[] {
  if (token < 256) return [token];
  const [left, right] = vocab.merges[token - 256] as [number, number];
  return [...tokenBytes(left, vocab), ...tokenBytes(right, vocab)];
}

export function decode(ids: number[], vocab: Vocab): string {
  return new TextDecoder().decode(
    new Uint8Array(ids.flatMap((id) => tokenBytes(id, vocab))),
  );
}

/** A token's text, or its bytes in hex when it is only part of a character. */
export function piece(token: number, vocab: Vocab): string {
  const raw = new Uint8Array(tokenBytes(token, vocab));
  try {
    return JSON.stringify(
      new TextDecoder("utf-8", { fatal: true }).decode(raw),
    );
  } catch {
    return `<${[...raw].map((b) => b.toString(16).padStart(2, "0")).join(" ")}>`;
  }
}

function main(): void {
  const vocab = loadVocab();
  console.log(`${vocab.name}: ${256 + vocab.merges.length} tokens`);
  // #region demo
  for (const text of [
    "The model reads tokens.",
    "Tokenization",
    "日本語",
    "🦊",
    "x = 4096",
  ]) {
    const ids = encode(text, vocab);
    const pieces = ids.map((id) => piece(id, vocab)).join(" ");
    const chars = [...text].length; // code points, as Python counts them
    const bytes = encoder.encode(text).length;
    console.log(
      `${String(chars).padStart(2)} chars ${String(bytes).padStart(2)} bytes ${String(ids.length).padStart(2)} tokens  ${pieces}`,
    );
  }
  // #endregion demo
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
