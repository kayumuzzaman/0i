// Loads the chapter's TEACHING tokenizer vocabulary (not any provider's) from the site's data file.
import { readFileSync } from "node:fs";

export type Vocab = {
  name: string;
  provenance: string;
  pattern: string;
  merges: [number, number][];
  corpus: string;
};

const PREFIX = "window.CHAPTER04_VOCAB = ";

export function loadVocab(): Vocab {
  const file = new URL(
    "../../../../assets/data/chapter04-vocab.js",
    import.meta.url,
  );
  const line = readFileSync(file, "utf8")
    .split("\n")
    .find((l) => l.startsWith(PREFIX));
  if (!line) throw new Error("no vocabulary in assets/data/chapter04-vocab.js");
  return JSON.parse(line.slice(PREFIX.length).replace(/;$/, "")) as Vocab;
}
