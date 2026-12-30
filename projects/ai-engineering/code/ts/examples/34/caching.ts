/**
 * Chapter 34: the two caches. An answer cache keyed so it cannot leak across access
 * rights, and a simulation of a provider's prefix cache that shows why the order of the
 * prompt decides the bill. The simulated cache follows the documented rules (an exact
 * prefix match, a 5-minute lifetime refreshed on each hit); it is not the provider's
 * code. Prices come from cost.ts. Prints the same lines as caching.py.
 */
import { createHash } from "node:crypto";
import { PRICES, requestCost, type Usage } from "./cost.ts";

// #region key
/** Everything that changes the right answer goes into the key; nothing else does. */
export function answerCacheKey(q: {
  text: string;
  tenant: string;
  groups: string[];
  model: string;
  promptVersion: string;
}): string {
  const normalised = q.text.trim().toLowerCase().replace(/\s+/g, " ");
  const parts = [
    normalised,
    q.tenant,
    [...q.groups].sort(), // the list itself: joined, ["a","b"] and ["a,b"] would be one key
    q.model,
    q.promptVersion,
  ];
  return createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex")
    .slice(0, 16);
}
// #endregion key

// #region prefix
interface Block {
  text: string;
  tokens: number;
}

/** Simulated prefix cache: a hit needs the exact same blocks up to the breakpoint, used within 300 s. */
export function simulate(
  layout: (t: number) => { prefix: Block[]; rest: Block[] },
  gapS: number,
  n: number,
) {
  const cache = new Map<string, number>(); // prefix hash -> expiry time in seconds
  let hits = 0;
  let dollars = 0;
  for (let i = 0; i < n; i++) {
    const now = i * gapS;
    const { prefix, rest } = layout(now);
    const key = createHash("sha256")
      .update(prefix.map((b) => b.text).join("\u0000"))
      .digest("hex");
    const hit = (cache.get(key) ?? -1) >= now;
    cache.set(key, now + 300); // a write, or a hit refreshing the lifetime
    if (hit) hits++;
    const usage: Usage = {
      cachedPrefix: prefix.reduce((s, b) => s + b.tokens, 0),
      freshInput: rest.reduce((s, b) => s + b.tokens, 0),
      output: 350,
    };
    dollars += requestCost(usage, PRICES.sonnet, hit ? "hit" : "write");
  }
  return { hits, dollars };
}

const SYSTEM: Block = {
  text: "You are Lore, Kestrel's support copilot. ...",
  tokens: 3_000,
};
const TOOLS: Block = { text: "[tool schemas]", tokens: 2_000 };
const question = (t: number): Block[] => [
  { text: `Current time: ${t}`, tokens: 20 },
  { text: "retrieved chunks and the question", tokens: 1_480 },
];

/** Tools go before the system text. Layout A opens that text with the timestamp, inside the cached prefix; layout B puts it after the breakpoint. */
export const layoutA = (t: number) => ({
  prefix: [TOOLS, question(t)[0], SYSTEM],
  rest: [question(t)[1]],
});
export const layoutB = (t: number) => ({
  prefix: [TOOLS, SYSTEM],
  rest: question(t),
});
// #endregion prefix

function keyDemo(): string[] {
  const base = {
    text: "What is the Q4 bonus pool?",
    tenant: "kestrel",
    groups: ["staff", "hr"],
    model: "claude-sonnet-5-6",
    promptVersion: "v12",
  };
  return [
    `HR user:                    ${answerCacheKey(base)}`,
    `same groups, other order:   ${answerCacheKey({ ...base, groups: ["hr", "staff"], text: "  what is the Q4  bonus pool? " })}`,
    `staff without HR:           ${answerCacheKey({ ...base, groups: ["staff"] })}`,
    `other tenant:               ${answerCacheKey({ ...base, tenant: "acme" })}`,
    `after a prompt change:      ${answerCacheKey({ ...base, promptVersion: "v13" })}`,
  ];
}

function prefixDemo(): string[] {
  const n = 20;
  const rows: [string, ReturnType<typeof simulate>][] = [
    ["A: timestamp first, a request a minute", simulate(layoutA, 60, n)],
    ["B: static first, a request a minute", simulate(layoutB, 60, n)],
    ["B: static first, a request every 400 s", simulate(layoutB, 400, n)],
  ];
  const none =
    requestCost(
      { cachedPrefix: 5_000, freshInput: 1_500, output: 350 },
      PRICES.sonnet,
      "none",
    ) * n;
  const out = rows.map(
    ([label, r]) =>
      `${label.padEnd(40)} hits ${String(r.hits).padStart(2)}/${n}  $${r.dollars.toFixed(4)}`,
  );
  out.push(`${"no caching at all".padEnd(40)}          $${none.toFixed(4)}`);
  return out;
}

const SECTIONS: Record<string, [string, () => string[]]> = {
  key: ["An answer-cache key that cannot leak", keyDemo],
  prefix: [
    "Prompt order and the provider's prefix cache, 20 Sonnet requests",
    prefixDemo,
  ],
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(SECTIONS);
  wanted.forEach((key, i) => {
    const [title, demo] = SECTIONS[key];
    console.log(`${i ? "\n" : ""}== ${title} ==`);
    for (const line of demo()) console.log(line);
  });
}
