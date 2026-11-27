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

export function route(
  models: Model[],
  category: string,
  minScore: number,
  usage: Usage,
): Model | null {
  if (!Number.isFinite(minScore))
    throw new Error("minScore must be a finite number");
  let best: Model | null = null;
  for (const model of models) {
    const score = Object.hasOwn(model.scores, category)
      ? model.scores[category]
      : undefined;
    if (score === undefined || score < minScore) continue;
    if (best === null) {
      best = model;
      continue;
    }
    const a = cost(model, usage);
    const b = cost(best, usage);
    const bestScore = best.scores[category] as number;
    if (
      a < b ||
      (a === b &&
        (score > bestScore || (score === bestScore && model.id < best.id)))
    ) {
      best = model;
    }
  }
  return best;
}
