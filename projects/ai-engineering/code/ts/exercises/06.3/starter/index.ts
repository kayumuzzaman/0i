export type Model = {
  id: string;
  priceIn: number; // USD per million input tokens
  priceOut: number; // USD per million output tokens
  scores: Record<string, number>; // task category -> your own eval score, 0 to 100
};
export type Usage = { inputTokens: number; outputTokens: number };

function cost(model: Model, usage: Usage): number {
  return (
    (usage.inputTokens / 1e6) * model.priceIn +
    (usage.outputTokens / 1e6) * model.priceOut
  );
}

/**
 * Picks one model for a task category, or null if none will do.
 *
 * This starter ignores the category and the threshold: it returns the cheapest model
 * for `usage` and nothing else. YOUR CHANGE, in this order:
 *   1. A model is eligible only if `scores[category]` exists and is at least `minScore`
 *      (equal is good enough). A model with no score for the category is not eligible.
 *   2. Among eligible models choose the lowest cost for `usage` (cost() above, not output
 *      price alone). Break a tie by the higher score for the category, then by id in
 *      ascending order.
 *   3. Return null when nothing is eligible.
 * Contract (the tests check exactly this): throw an Error when `minScore` is not a finite
 * number. Do not modify `models`.
 */
export function route(
  models: Model[],
  category: string,
  minScore: number,
  usage: Usage,
): Model | null {
  void category;
  void minScore;
  let best: Model | null = null;
  for (const model of models) {
    if (best === null || cost(model, usage) < cost(best, usage)) best = model;
  }
  return best;
}
