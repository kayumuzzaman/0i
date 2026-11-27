// From Zero to AI Engineer, Chapter 4: data for the attention viewer, the next-token loop and the
// tokenizer's cost line. The vectors and scores are EXAMPLE values written for this chapter, not a
// real model's. The prices mirror dated ch4- entries in data/facts.json (a test checks them).
window.CHAPTER04_PLAYGROUNDS = Object.freeze({
  attention: Object.freeze({
    provenance: "EXAMPLE: author-written 2-D query and key vectors, 2026-11-18; a real model learns them.",
    tokens: Object.freeze(["The", " cat", " sat", " because", " it", " was", " tired"]),
    queries: Object.freeze([[0.2, 0.1], [0.6, 0.4], [1.2, 0.3], [0.1, 1.0], [2.0, 0.5], [0.4, 1.5], [1.0, 1.4]]),
    keys: Object.freeze([[0.1, 0.0], [1.0, 0.2], [0.2, 1.0], [0.0, 0.3], [0.6, 0.1], [0.3, 0.6], [0.8, 0.9]])
  }),
  loop: Object.freeze({
    provenance: "EXAMPLE: author-written scores, 2026-11-18; a lookup on the last token stands in for the model.",
    start: Object.freeze(["The", " cat"]),
    vocabulary: Object.freeze([" sat", " on", " the", " mat", ".", "<end>"]),
    end: "<end>",
    table: Object.freeze({
      " cat": [2.0, 0.1, 0.3, 0.2, 0.5, -1.0],
      " sat": [-1.0, 2.5, 0.4, 0.1, 0.8, 0.0],
      " on": [-1.0, -1.0, 3.0, 0.5, -0.5, -2.0],
      " the": [0.2, -1.0, -2.0, 2.2, -1.0, -2.0],
      " mat": [-0.5, 0.3, -1.0, -2.0, 2.4, 0.5],
      ".": [-2.0, -2.0, -1.0, -2.0, -2.0, 3.0]
    })
  }),
  prices: Object.freeze([
    { label: "Claude Sonnet 5.5", fact: "ch4-price-claude-sonnet-5-5", checked: "2026-11-18", inputPerMTok: 2, outputPerMTok: 10 },
    { label: "gpt-6.2-sol (short context)", fact: "ch4-price-gpt-6-2-sol", checked: "2026-11-18", inputPerMTok: 2, outputPerMTok: 10 },
    { label: "Claude Haiku 5.5 (prompts up to 100k)", fact: "ch4-price-claude-haiku-5-5", checked: "2026-11-18", inputPerMTok: 0.1, outputPerMTok: 0.5 }
  ])
});
