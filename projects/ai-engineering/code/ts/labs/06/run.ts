import { PRICES, PROMPT, PROVENANCE, recordedCall } from "./recorded.ts";

const args = process.argv.slice(2);
if (args.some((x) => x !== "--solution") || args.length > 1)
  throw new Error("usage: run.ts [--solution]");
const { compare, table } = args.includes("--solution")
  ? await import("./solution/index.ts")
  : await import("./starter/index.ts");

console.log(PROVENANCE);
const ids = [
  "example-small",
  "example-medium",
  "example-large",
  "example-flaky",
];
const rows = await compare(PROMPT, ids, recordedCall, PRICES);
const cells = table(rows);
const widths = cells[0].map((_, i) =>
  Math.max(...cells.map((r) => r[i].length)),
);
for (const row of cells) {
  console.log(
    row
      .map((c, i) => c.padEnd(widths[i]))
      .join(" | ")
      .trimEnd(),
  );
}
