/**
 * Lab 10: a ticket classifier with structured output, a versioned prompt and a
 * measured score.
 *
 *   pnpm exec tsx labs/10/triage.ts               # your starter, offline
 *   pnpm exec tsx labs/10/triage.ts --solution    # the reference code, offline
 *   LIVE=1 pnpm exec tsx labs/10/triage.ts --solution   # a local model classifies
 *
 * By default everything runs offline from the recorded replies in
 * `assets/data/chapter10-tickets.js`: no network call, no API key and no provider.
 * With `LIVE=1` each ticket goes to a local model with the lab's prompt instead
 * (`shared/live`; see Run the code), and the score is that model's.
 */
const args = process.argv.slice(2);
const useSolution = args.includes("--solution");
if (args.filter((a) => a !== "--solution").length > 0) {
  console.error("usage: triage.ts [--solution]");
  process.exit(2);
}

// Only the selected folder is imported: the starter's modules are unfinished,
// and importing them would break the run that is not using them. The starter
// and the solution hold the same shape, so the type of one is the type of both.
import type * as Solution from "./solution/evaluate.ts";

const lib: typeof Solution = await import(
  useSolution ? "./solution/evaluate.ts" : "./starter/evaluate.ts"
);

const { prompt, report, versions } = lib.runLab();
console.log(lib.RECORDINGS);
console.log("");
console.log("Prompt");
console.log("------");
console.log(prompt.text);
console.log("");
console.log(
  `Tokens: ${prompt.tokens} (estimated) · sections: ${prompt.sections
    .map((section) => `${section.name} ${section.tokens}`)
    .join(", ")}`,
);
console.log(
  `Cost at $${lib.PRICE_PER_MILLION_TOKENS.toFixed(2)} per million input tokens: $${prompt.estimatedCost.toFixed(6)}`,
);
console.log("");
console.log("Measured on the recorded tickets");
console.log("--------------------------------");
console.log(`Tickets: ${report.total}`);
console.log(`Accuracy: ${report.accuracy.toFixed(4)}`);
console.log(`Precision (bug): ${report.precision.toFixed(4)}`);
console.log(`Recall (bug): ${report.recall.toFixed(4)}`);
console.log(`F1 (bug): ${report.f1.toFixed(4)}`);
console.log("");
console.log("Confusion matrix (rows are the true labels)");
const classes = report.matrix.classes;
console.log(["actual \\ predicted", ...classes].join("\t"));
report.matrix.counts.forEach((row, i) => {
  console.log([classes[i] ?? "", ...row].join("\t"));
});
console.log("");
console.log("Prompt versions");
for (const version of versions) {
  console.log(`${version.id} v${version.version} ${version.hash}`);
}
