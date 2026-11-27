/**
 * EXAMPLE: scoring a classifier with the shared measurement layer.
 *
 * The twelve labelled tickets and the replies below were written by hand for
 * this book. They were not captured from a live API, and the scores are not a
 * measurement of a real model.
 *
 * Run it:
 *
 *   pnpm exec tsx examples/10/scoring.ts
 *
 * The Python twin is `code/py/examples/10/scoring.py`; the two print the same
 * lines, so the recording in `scoring.txt` holds for both.
 */
import {
  accuracy,
  confusionMatrix,
  f1,
  precision,
  recall,
} from "../../shared/metrics/index.ts";

type Pair = { predicted: string; actual: string };

// The hand-written labelled set: one true label and one predicted label per
// ticket. Five are really bugs; the model found four of them and called
// nothing else a bug.
const PAIRS: Pair[] = [
  { actual: "bug", predicted: "bug" },
  { actual: "question", predicted: "question" },
  { actual: "feature-request", predicted: "feature-request" },
  { actual: "bug", predicted: "bug" },
  { actual: "feature-request", predicted: "feature-request" },
  { actual: "bug", predicted: "bug" },
  { actual: "question", predicted: "question" },
  { actual: "feature-request", predicted: "feature-request" },
  { actual: "bug", predicted: "question" },
  { actual: "feature-request", predicted: "feature-request" },
  { actual: "bug", predicted: "bug" },
  { actual: "question", predicted: "feature-request" },
];

const POSITIVE = "bug";

// #region scores
console.log(`Tickets: ${PAIRS.length}`);
console.log(`Accuracy: ${accuracy(PAIRS).toFixed(4)}`);
console.log(
  `Precision (${POSITIVE}): ${precision(PAIRS, POSITIVE).toFixed(4)}`,
);
console.log(`Recall (${POSITIVE}): ${recall(PAIRS, POSITIVE).toFixed(4)}`);
console.log(`F1 (${POSITIVE}): ${f1(PAIRS, POSITIVE).toFixed(4)}`);
console.log("");
console.log("Confusion matrix (rows are the true labels)");
const matrix = confusionMatrix(PAIRS);
console.log(["actual \\ predicted", ...matrix.classes].join("\t"));
matrix.counts.forEach((row, index) => {
  console.log([matrix.classes[index] ?? "", ...row].join("\t"));
});
console.log("");
console.log("One class's own row:");
for (const score of matrix.perClass) {
  console.log(
    `  ${score.class.padEnd(16)} precision ${score.precision.toFixed(4)}  recall ${score.recall.toFixed(4)}  f1 ${score.f1.toFixed(4)}  support ${score.support}`,
  );
}
console.log(
  `Macro F1 (the unweighted mean of the per-class F1 scores): ${matrix.macroF1.toFixed(4)}`,
);
// #endregion scores
