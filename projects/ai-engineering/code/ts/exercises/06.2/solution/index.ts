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

export function chooseModels(
  models: Model[],
  licences: Licences,
  options: Options,
): Model[] {
  return models.filter((m) => {
    if (options.maxPriceOut !== undefined) {
      if (m.priceOut === null || m.priceOut > options.maxPriceOut) return false;
    }
    if (options.minContext !== undefined) {
      if (m.contextWindow === null || m.contextWindow < options.minContext)
        return false;
    }
    if (options.commercialOnly === true) {
      if (licences[m.licence]?.commercial !== true) return false;
    }
    return true;
  });
}
