import { complete, liveModel, PROMPT, PROVENANCE } from "./complete.ts";

const args = process.argv.slice(2);
if (args.some((x) => x !== "--solution") || args.length > 1)
  throw new Error("usage: run.ts [--solution]");
const { summarize } = args.includes("--solution")
  ? await import("./solution/index.ts")
  : await import("./starter/index.ts");
const live = process.env.LIVE === "1";
try {
  console.log(
    live
      ? `LIVE ${process.env.BACKEND}: ${liveModel()}; ${new Date().toISOString()}`
      : PROVENANCE,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
}
const temperatures =
  live && process.env.BACKEND === "openai"
    ? [undefined]
    : live
      ? [0.2, 1]
      : [0.2, 1, undefined];
for (const temperature of temperatures) {
  const rows = [];
  for (let trial = 0; trial < 5; trial++)
    rows.push(
      await complete({ prompt: PROMPT, maxOutput: 64, trial, temperature }),
    );
  console.log(
    JSON.stringify({
      setting: temperature ?? "default",
      rows,
      summary: summarize(rows),
    }),
  );
}
