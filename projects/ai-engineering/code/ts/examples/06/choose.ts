import { readFileSync } from "node:fs";

type Model = {
  id: string;
  licence: string;
  priceOut: number | null;
  contextWindow: number | null;
};
const catalogue = JSON.parse(
  readFileSync(
    new URL(
      "../../../../assets/data/chapter06-catalogue.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  models: Model[];
  licences: Record<string, { commercial: boolean | null }>;
};

// #region choose
// Hard limits first, then rank. A value the provider page did not confirm (null)
// fails a limit on that value: unknown is not the same as "fine".
function choose(
  minContext: number,
  maxPriceOut: number,
  permissiveOnly: boolean,
) {
  return catalogue.models
    .filter((m) => m.contextWindow !== null && m.contextWindow >= minContext)
    .filter((m) => m.priceOut !== null && m.priceOut <= maxPriceOut)
    .filter(
      (m) =>
        !permissiveOnly || catalogue.licences[m.licence]?.commercial === true,
    )
    .sort(
      (a, b) => (a.priceOut ?? 0) - (b.priceOut ?? 0) || (a.id < b.id ? -1 : 1),
    );
}
// #endregion choose

for (const [minContext, maxPriceOut, permissiveOnly] of [
  [200_000, 5, false],
  [200_000, 5, true],
  [2_000_000, 100, false],
] as const) {
  const found = choose(minContext, maxPriceOut, permissiveOnly);
  console.log(
    `context >= ${minContext}, output <= $${maxPriceOut}/M, permissive only: ${permissiveOnly}`,
  );
  console.log(`  ${found.length ? found.map((m) => m.id).join(", ") : "none"}`);
}
