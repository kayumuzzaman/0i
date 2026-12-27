/**
 * EXAMPLE: semantic search over the Kestrel documents.
 *
 * The corpus, the vectors and the arithmetic all come from the book's one
 * shared retrieval layer, `code/ts/shared/retrieval`. This file only
 * *calls* it: `embed` looks a text up in the shipped corpus and `retrieve`
 * ranks the documents against it. There is no private copy of the similarity
 * here, so the number this prints is the number Chapter 13, Chapter 14,
 * Chapter 15 and Project C print for the same query.
 *
 * Run it:
 *
 *   pnpm exec tsx examples/12/search.ts
 *
 * The Python twin is `code/py/examples/12/search.py`; the two print the same
 * lines, so the recording in `search.txt` holds for both.
 */
import {
  buildCorpusIndex,
  cosineSimilarity,
  embed,
  retrieve,
} from "../../shared/retrieval/index.ts";

// #region search
const QUERY = "Which platform service delivers webhooks?";

const vector = embed(QUERY);
const index = buildCorpusIndex();
const hits = retrieve(vector, index, { k: 5 });

console.log(`Query: ${QUERY}`);
console.log(`Vector: ${vector.length} dimensions`);
console.log("");
console.log("Top 5 documents:");
for (const hit of hits) {
  console.log(`  ${hit.id}  cosine ${hit.score.toFixed(4)}`);
}
console.log("");

// The similarity of a vector with itself is 1, and with its own negation is
// -1. That is the whole range cosine similarity has.
console.log(`cosine(v, v) = ${cosineSimilarity(vector, vector).toFixed(4)}`);
console.log(
  `cosine(v, -v) = ${cosineSimilarity(
    vector,
    vector.map((x) => -x),
  ).toFixed(4)}`,
);
console.log("");

// A text the corpus does not hold still gets a vector: `embed` hashes it with
// the same function that made every stored vector, so its scores are honest.
// No document is about signing keys, and the best match only shares words.
const UNSEEN = "How do I rotate the signing key?";
const unseen = embed(UNSEEN);
const best = retrieve(unseen, index, { k: 1 })[0];
console.log(`Unseen text, hashed like any other: ${UNSEEN}`);
console.log(
  `  cosine ${cosineSimilarity(vector, unseen).toFixed(4)} with the query's vector`,
);
console.log(`  best document ${best?.id}  cosine ${best?.score.toFixed(4)}`);
// #endregion search
