/**
 * The reranker before-and-after: recall@k, MRR and nDCG on the held-out
 * split of the Kestrel questions, with and without the trained reranker.
 *
 * The "after" scores come from `shared/reranker`: a genuine feature-based
 * learning-to-rank model fitted offline from the Kestrel labels, with its
 * learned weights pinned in `shared/reranker/model.json`. It is NOT a
 * transformer cross-encoder and no model is downloaded or run live. Both
 * language tracks load the same artifact, so neither can disagree about a
 * number.
 *
 * Everything else here is the shared layer: `buildCorpusIndex`, `embed`,
 * `retrieve`, `rerank` and `recallAtK`/`meanReciprocalRank`/`ndcg`. This file
 * only wires them together and prints the result.
 */
import {
  type RankedQuery,
  retrievalMetrics,
} from "../../shared/metrics/index.ts";
// #region reranker-before-after
import { rerank as learnedRerank } from "../../shared/reranker/index.ts";
import {
  buildCorpusIndex,
  type Corpus,
  embed,
  rerank,
  retrieve,
} from "../../shared/retrieval/index.ts";

function run(corpus: Corpus, k: number): void {
  const index = buildCorpusIndex();
  const testQuestions = corpus.questions.filter((q) => q.split === "test");

  const before: RankedQuery[] = [];
  const after: RankedQuery[] = [];
  for (const question of testQuestions) {
    const candidates = retrieve(embed(question.text), index, { k });
    before.push({
      ranked: candidates.map((c) => c.id),
      relevant: question.relevantDocIds,
    });
    const scores = learnedRerank(question.text, candidates);
    const scoreById: Record<string, number> = {};
    candidates.forEach((candidate, i) => {
      scoreById[candidate.id] = scores[i] ?? 0;
    });
    const reranked = rerank(question.text, candidates, { scores: scoreById });
    after.push({
      ranked: reranked.map((c) => c.id),
      relevant: question.relevantDocIds,
    });
  }

  const beforeMetrics = retrievalMetrics(before, k);
  const afterMetrics = retrievalMetrics(after, k);

  console.log(`Held-out questions: ${testQuestions.length}, k = ${k}`);
  console.log("");
  console.log("            recall@k    MRR       nDCG");
  console.log(
    `before      ${beforeMetrics.recallAtK.toFixed(4)}      ${beforeMetrics.meanReciprocalRank.toFixed(4)}    ${beforeMetrics.ndcg.toFixed(4)}`,
  );
  console.log(
    `after       ${afterMetrics.recallAtK.toFixed(4)}      ${afterMetrics.meanReciprocalRank.toFixed(4)}    ${afterMetrics.ndcg.toFixed(4)}`,
  );
}
// #endregion reranker-before-after

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { loadCorpus } = await import("../../shared/retrieval/index.ts");
  run(loadCorpus(), 5);
}
