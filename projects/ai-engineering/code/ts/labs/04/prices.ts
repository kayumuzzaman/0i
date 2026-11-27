// List prices in US dollars per million tokens, pinned in this one place. Each row mirrors a
// dated `ch4-` entry in data/facts.json, and a lab test checks that they agree. Prices change:
// re-check the source before you rely on them.
export type ListedPrice = {
  label: string;
  fact: string;
  checked: string;
  inputPerMTok: number;
  outputPerMTok: number;
};

export const PRICES: ListedPrice[] = [
  {
    label: "Claude Sonnet 5.5",
    fact: "ch4-price-claude-sonnet-5-5",
    checked: "2026-11-18",
    inputPerMTok: 2,
    outputPerMTok: 10,
  },
  {
    label: "gpt-6.2-sol (short context)",
    fact: "ch4-price-gpt-6-2-sol",
    checked: "2026-11-18",
    inputPerMTok: 2,
    outputPerMTok: 10,
  },
  {
    label: "Claude Haiku 5.5 (prompts up to 100k)",
    fact: "ch4-price-claude-haiku-5-5",
    checked: "2026-11-18",
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
  },
];
