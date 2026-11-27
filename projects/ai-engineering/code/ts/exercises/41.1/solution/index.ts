/**
 * Exercise 41.1 Solution: Retrieval Recall@k & Mean Reciprocal Rank (MRR)
 */

export class RetrievalMetricsEvaluator {
  computeRecallAtK(
    retrievedPerQuery: string[][],
    relevantPerQuery: string[][],
    k: number,
  ): number {
    if (
      retrievedPerQuery.length === 0 ||
      retrievedPerQuery.length !== relevantPerQuery.length
    ) {
      return 0;
    }

    let totalRecall = 0;
    for (let i = 0; i < retrievedPerQuery.length; i++) {
      const topK = retrievedPerQuery[i].slice(0, k);
      const relevant = relevantPerQuery[i];
      if (relevant.length === 0) continue;

      const matched = topK.filter((id) => relevant.includes(id));
      totalRecall += matched.length / relevant.length;
    }

    return totalRecall / retrievedPerQuery.length;
  }

  computeMRR(
    retrievedPerQuery: string[][],
    relevantPerQuery: string[][],
  ): number {
    if (
      retrievedPerQuery.length === 0 ||
      retrievedPerQuery.length !== relevantPerQuery.length
    ) {
      return 0;
    }

    let totalRR = 0;
    for (let i = 0; i < retrievedPerQuery.length; i++) {
      const retrieved = retrievedPerQuery[i];
      const relevant = relevantPerQuery[i];
      if (relevant.length === 0) continue;

      let firstRank = 0;
      for (let rank = 0; rank < retrieved.length; rank++) {
        if (relevant.includes(retrieved[rank])) {
          firstRank = rank + 1;
          break;
        }
      }

      if (firstRank > 0) {
        totalRR += 1 / firstRank;
      }
    }

    return totalRR / retrievedPerQuery.length;
  }
}
