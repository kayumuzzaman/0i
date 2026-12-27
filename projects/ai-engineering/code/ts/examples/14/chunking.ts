/**
 * Chapter 14's chunking example: one long passage, cut four ways, searched.
 *
 * The Kestrel documents in `corpus.json` are 92 to 167 characters long, so at
 * any chunk size the labs use each of them is a single chunk, and the chunk
 * size cannot change anything there. This example uses the one passage the
 * book ships that is long enough to split: the 635-character demo passage
 * `KES-DOC-901` that Figure 14.2 and the chunking playground draw (the text is
 * the one `tools/precompute/chapter14-retrieval.py` writes into
 * `assets/data/chapter14-corpus.js`; it is not one of Kestrel's 40 documents).
 *
 * It cuts the passage with the shared chunker four ways, embeds **each
 * chunk** by its own words with the shared `hashVector` (so no stored vector
 * is borrowed), and asks one question. For each cut it prints the chunks, the
 * chunk the search ranks first, and whether that chunk holds the whole
 * sentence that answers the question. That last line is *evidence coverage*:
 * the right passage found is not the same as the right sentence handed over.
 *
 * Run it with `pnpm exec tsx examples/14/chunking.ts`. The output is recorded
 * in `chunking.txt`, and the Python twin prints the same lines.
 */

import {
  type ChunkOptions,
  chunk,
  cosineSimilarity,
  hashVector,
} from "../../shared/retrieval/index.ts";

const PASSAGE =
  "Kestrel platform service map, extended cut.\n" +
  "Relay delivers webhooks to subscribed endpoints and retries on failure " +
  "with backoff.\n" +
  "Atlas accepts all inbound API traffic, enforces the tenant and " +
  "access-group checks, and forwards a request only after both checks " +
  "pass.\n" +
  "Finch builds the document index that Chapter 13 searches: it reads the " +
  "Commerce and Platform document stores, chunks each document, embeds " +
  "the chunks and writes them to the shared vector index on a schedule.\n" +
  "A reader who wants the whole platform in one paragraph should read this " +
  "page twice: once for the three services, and once for how a request " +
  "actually crosses them.";

// #region cuts
const QUESTION =
  "Which service embeds the chunks and writes them to the vector index?";
/** The sentence that answers the question, as it stands in the passage. */
const ANSWER = PASSAGE.slice(
  PASSAGE.indexOf("Finch builds"),
  PASSAGE.indexOf("schedule.") + "schedule.".length,
);

const CUTS: {
  strategy: "fixed" | "sentence";
  chunkSize: number;
  overlap: number;
}[] = [
  { strategy: "fixed", chunkSize: 120, overlap: 40 },
  { strategy: "fixed", chunkSize: 400, overlap: 80 },
  { strategy: "fixed", chunkSize: 500, overlap: 80 },
  { strategy: "sentence", chunkSize: 400, overlap: 0 },
];

console.log(
  "EXAMPLE data: the 635-character demo passage KES-DOC-901, not a Kestrel document.",
);
const answerStart = PASSAGE.indexOf(ANSWER);
console.log(
  `Passage: ${PASSAGE.length} characters. Answer sentence: characters ${answerStart}-${answerStart + ANSWER.length} (${ANSWER.length} long).`,
);
console.log(`Question: ${QUESTION}`);
const query = hashVector(QUESTION);
for (const cut of CUTS) {
  const options: ChunkOptions = { ...cut, documentId: "KES-DOC-901" };
  const chunks = chunk(PASSAGE, options);
  console.log("");
  console.log(
    `${cut.strategy}, chunk size ${cut.chunkSize}, overlap ${cut.overlap}: ${chunks.length} chunks`,
  );
  for (const piece of chunks) {
    const whole = piece.text.includes(ANSWER)
      ? " (holds the whole answer)"
      : "";
    console.log(
      `  ${piece.id}  ${String(piece.start).padStart(3)}-${String(piece.end).padEnd(3)}${whole}`,
    );
  }
  const scoreOf = (text: string): number =>
    cosineSimilarity(query, hashVector(text));
  const ranked = [...chunks].sort(
    (a, b) => scoreOf(b.text) - scoreOf(a.text) || a.index - b.index,
  );
  const top = ranked[0];
  if (top === undefined) continue;
  console.log(
    `  ranked first: ${top.id} (cosine ${scoreOf(top.text).toFixed(4)})`,
  );
  console.log(
    `  the model is handed the whole answer: ${top.text.includes(ANSWER) ? "yes" : "no"}`,
  );
}
// #endregion cuts
