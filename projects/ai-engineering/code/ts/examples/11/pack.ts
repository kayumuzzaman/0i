/**
 * Chapter 11's first example: pack a context window, and say what did not fit.
 *
 * Run it with `npx tsx examples/11/pack.ts`. The output is recorded in
 * `pack.txt`, and the Python twin prints the same lines.
 */
import {
  type ContextSource,
  packContext,
} from "../../labs/11/solution/index.ts";

// #region sources
/** EXAMPLE sources: a small support desk with three kinds of context. */
const SOURCES: ContextSource[] = [
  {
    id: "question",
    origin: "user",
    text: "When does the cache fix ship?",
    priority: 100,
    required: true,
  },
  {
    id: "profile",
    origin: "profile",
    text: "The user's name is Sam.",
    priority: 10,
  },
  {
    id: "history",
    origin: "history",
    text: "Sam asked about the deployment last week.",
    priority: 5,
  },
  {
    id: "doc",
    origin: "retrieval",
    text: "Release notes: the cache fix ships on Friday.",
    priority: 1,
  },
];
// #endregion sources

// #region pack
// The system section is 31 tokens, so a budget of 60 leaves room for the
// question (8 tokens) and two sources.
for (const budget of [100, 60, 45]) {
  const result = packContext(SOURCES, budget);
  console.log(`budget ${budget}: ${result.tokens} tokens used`);
  for (const item of result.packed) {
    console.log(
      `  kept   ${item.id.padEnd(9)} ${String(item.tokens).padStart(2)} tokens  ${item.origin}`,
    );
  }
  for (const item of result.dropped) {
    console.log(
      `  dropped ${item.id.padEnd(9)} ${String(item.tokens).padStart(2)} tokens  ${item.reason}`,
    );
  }
}
// #endregion pack
