export type Model = {
  id: string;
  licence: string; // a key of the licence table
  priceOut: number | null; // USD per million output tokens; null = not confirmed
  contextWindow: number | null; // tokens; null = not confirmed
};
export type Licences = Record<string, { commercial: boolean | null }>;
export type Options = {
  maxPriceOut?: number;
  minContext?: number;
  commercialOnly?: boolean;
};

/**
 * Returns the models that pass every limit, in their original order. A limit on a value that
 * is null (not confirmed) rejects the model: unknown is not "fine".
 *
 * YOUR CHANGE: add the licence filter. With `commercialOnly: true`, keep a model only when
 * its licence is in `licences` AND that entry's `commercial` is exactly `true`. A `null`
 * (not confirmed), a `false`, or a licence missing from the table all mean "not permitted".
 * Without the option (or with `false`) behaviour is unchanged. Do not modify the inputs.
 */
export function chooseModels(
  models: Model[],
  licences: Licences,
  options: Options,
): Model[] {
  void licences;
  return models.filter((m) => {
    if (options.maxPriceOut !== undefined) {
      if (m.priceOut === null || m.priceOut > options.maxPriceOut) return false;
    }
    if (options.minContext !== undefined) {
      if (m.contextWindow === null || m.contextWindow < options.minContext)
        return false;
    }
    return true;
  });
}
