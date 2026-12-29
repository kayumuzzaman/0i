/**
 * Lab 14: a RAG pipeline, end to end.
 *
 *   pnpm exec tsx labs/14/rag.ts               # your starter, offline
 *   pnpm exec tsx labs/14/rag.ts --solution    # the reference code, offline
 *   LIVE=1 pnpm exec tsx labs/14/rag.ts --solution   # the answer from a local model
 *
 * By default everything runs offline from the recorded replies in
 * `assets/data/chapter14-generation.js`: no network call, no API key and no
 * provider. With `LIVE=1` the reference service sends the same prompt to a local
 * model instead (`shared/live`; see Run the code). Retrieval, citations and
 * metrics are the same either way.
 */
const args = process.argv.slice(2);
const useSolution = args.includes("--solution");
if (args.filter((a) => a !== "--solution").length > 0) {
  console.error("usage: rag.ts [--solution]");
  process.exit(2);
}

// Only the selected folder is imported: the starter's modules are unfinished,
// and importing them would break the run that is not using them. The starter
// and the solution hold the same shape, so the type of one is the type of both.
import type * as Solution from "./solution/service.ts";

const lib: typeof Solution = await import(
  useSolution ? "./solution/service.ts" : "./starter/service.ts"
);

const rag = new lib.RagService();
const reply = lib.REPLIES[0];
// The recorded question belongs to the Kestrel platform reader. A service
// must be told who is asking; a tenantless request is denied.
const reader = {
  tenantId: "kestrel-platform",
  groups: ["engineering", "support"],
};

console.log(lib.PROVENANCE);
console.log("");
console.log("Question");
console.log("--------");
console.log(reply?.question ?? "");
console.log("");
console.log("Retrieved");
console.log("---------");
const answer = rag.answer(reply?.question ?? "", reader);
for (const result of answer.retrieved) {
  console.log(`${result.id}\t${result.score.toFixed(6)}`);
}
console.log("");
console.log("Answer");
console.log("------");
console.log(answer.answer);
console.log("");
console.log("Citations");
console.log("---------");
for (const citation of answer.citations) {
  console.log(`${citation.chunkId}\t${citation.text.slice(0, 70)}`);
}
console.log("");
console.log("Measured on the held-out test split");
console.log("-----------------------------------");
const { metrics, perQuestion } = lib.measureRetrieval(3);
console.log(`Questions: ${perQuestion.length}`);
for (const row of perQuestion) {
  console.log(
    `${row.id}\trecall ${(row.hits / row.relevantDocIds.length).toFixed(4)}\trr ${row.reciprocalRank.toFixed(4)}\t${row.ranked.join(", ")}`,
  );
}
console.log("");
console.log(`Recall@3: ${metrics.recallAtK.toFixed(4)}`);
console.log(`MRR: ${metrics.meanReciprocalRank.toFixed(4)}`);
console.log(`nDCG: ${metrics.ndcg.toFixed(4)}`);
