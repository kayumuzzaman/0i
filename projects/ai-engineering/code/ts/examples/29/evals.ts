/**
 * Chapter 29 Example: Production Evaluation Pipeline for LLM Applications.
 *
 * Demonstrates:
 * 1. Deterministic evaluators (required keywords, prohibited phrases).
 * 2. Reference-based overlap metrics (ROUGE-1 unigram recall and precision).
 * 3. The place of an LLM judge. mockLLMJudge calls no model: it is a stand-in.
 * 4. CI evaluation gate: exit code 1 when a result misses its threshold.
 */

export interface TestCase {
  id: string;
  input: string;
  reference: string;
  actual: string;
}

export interface EvalResult {
  testId: string;
  deterministicPassed: boolean;
  rouge1Recall: number;
  judgeScore: number;
  passed: boolean;
}

/** The gate: the averages must reach these, and no answer may break a rule. */
export const MIN_ROUGE1_RECALL = 0.7;
export const MIN_JUDGE_SCORE = 4;

export function evaluateDeterministic(
  actual: string,
  requiredTerms: string[],
  prohibitedTerms: string[],
): boolean {
  const lower = actual.toLowerCase();
  const hasAllRequired = requiredTerms.every((term) =>
    lower.includes(term.toLowerCase()),
  );
  const hasNoProhibited = !prohibitedTerms.some((term) =>
    lower.includes(term.toLowerCase()),
  );
  return hasAllRequired && hasNoProhibited;
}

export function computeRouge1(
  actual: string,
  reference: string,
): { recall: number; precision: number; f1: number } {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 0);

  const actTokens = tokenize(actual);
  const refTokens = tokenize(reference);

  if (refTokens.length === 0 || actTokens.length === 0) {
    return { recall: 0, precision: 0, f1: 0 };
  }

  const refSet = new Map<string, number>();
  for (const t of refTokens) {
    refSet.set(t, (refSet.get(t) || 0) + 1);
  }

  let overlap = 0;
  const actSet = new Map<string, number>();
  for (const t of actTokens) {
    actSet.set(t, (actSet.get(t) || 0) + 1);
  }

  for (const [token, actCount] of actSet.entries()) {
    const refCount = refSet.get(token) || 0;
    overlap += Math.min(actCount, refCount);
  }

  const recall = overlap / refTokens.length;
  const precision = overlap / actTokens.length;
  const f1 =
    recall + precision > 0
      ? (2 * (recall * precision)) / (recall + precision)
      : 0;

  return {
    recall: Math.round(recall * 100) / 100,
    precision: Math.round(precision * 100) / 100,
    f1: Math.round(f1 * 100) / 100,
  };
}

/**
 * Calls no model. It turns the ROUGE-1 recall into a score and a fixed sentence,
 * so it says nothing that the recall did not say. A real judge sends the input,
 * the answer and a rubric to a model.
 */
export function mockLLMJudge(
  _input: string,
  actual: string,
  reference: string,
): { score: number; reasoning: string } {
  const rouge = computeRouge1(actual, reference);
  if (rouge.recall >= 0.8 && actual.length > 20) {
    return {
      score: 5,
      reasoning:
        "Answer is factually grounded, complete, and directly answers the query.",
    };
  }
  if (rouge.recall >= 0.5) {
    return {
      score: 4,
      reasoning: "Answer is mostly accurate with minor terminology variations.",
    };
  }
  return {
    score: 2,
    reasoning:
      "Answer omitted key requirements from the reference specification.",
  };
}

export const GOLDEN_CASES: TestCase[] = [
  {
    id: "TC-01",
    input: "What is Kestrel's API rate limit for standard tier teams?",
    reference:
      "Standard tier teams have a rate limit of 100 requests per minute with burst up to 150.",
    actual:
      "Standard tier teams have a rate limit of 100 requests per minute with burst up to 150 requests.",
  },
  {
    id: "TC-02",
    input: "How are credentials managed in Kestrel sandboxes?",
    reference:
      "Sandboxes receive ephemeral scoped tokens with a 15-minute time-to-live and read-only access.",
    actual:
      "Sandboxes receive ephemeral scoped tokens with a 15-minute time-to-live and strictly read-only access.",
  },
  {
    id: "TC-03",
    input: "Where do I configure incident notification channels?",
    reference:
      "Configure alert routing under Settings > Team Integrations > Notification Rules.",
    actual:
      "Configure alert routing under Settings > Team Integrations > Notification Rules to dispatch to Slack.",
  },
];

/** Prints the report and returns true when the gate passed. */
export function runEvaluationSuite(testCases = GOLDEN_CASES): boolean {
  console.log("=== Kestrel Production Evaluation Suite ===");
  console.log(
    `Running evaluation across ${testCases.length} golden test cases...\n`,
  );

  const results: EvalResult[] = [];

  for (const tc of testCases) {
    const detPass = evaluateDeterministic(
      tc.actual,
      ["100", "ephemeral", "settings"].filter((_, i) =>
        tc.id === "TC-01" ? i === 0 : tc.id === "TC-02" ? i === 1 : i === 2,
      ),
      ["as an ai language model", "sorry, but"],
    );

    const rouge = computeRouge1(tc.actual, tc.reference);
    const judge = mockLLMJudge(tc.input, tc.actual, tc.reference);
    const passed =
      detPass &&
      rouge.recall >= MIN_ROUGE1_RECALL &&
      judge.score >= MIN_JUDGE_SCORE;

    results.push({
      testId: tc.id,
      deterministicPassed: detPass,
      rouge1Recall: rouge.recall,
      judgeScore: judge.score,
      passed,
    });

    console.log(`Test [${tc.id}]:`);
    console.log(`  Deterministic Rules: ${detPass ? "PASS" : "FAIL"}`);
    console.log(
      `  ROUGE-1 Recall:      ${rouge.recall.toFixed(2)} (F1: ${rouge.f1.toFixed(2)})`,
    );
    console.log(`  LLM Judge Score:     ${judge.score}/5 (${judge.reasoning})`);
    console.log(`  Outcome:             ${passed ? "PASSED" : "FAILED"}\n`);
  }

  const passCount = results.filter((r) => r.passed).length;
  const rulesCount = results.filter((r) => r.deterministicPassed).length;
  const avgRecall =
    results.reduce((acc, r) => acc + r.rouge1Recall, 0) / results.length;
  const avgJudge =
    results.reduce((acc, r) => acc + r.judgeScore, 0) / results.length;
  const gatePassed =
    rulesCount === results.length &&
    avgRecall >= MIN_ROUGE1_RECALL &&
    avgJudge >= MIN_JUDGE_SCORE;

  console.log("=== CI Evaluation Gate Report ===");
  console.log(`Total Test Cases:    ${results.length}`);
  console.log(
    `Passing Cases:       ${passCount}/${results.length} (${Math.round((passCount / results.length) * 100)}%)`,
  );
  console.log(
    `Deterministic Rules: ${rulesCount}/${results.length} (Gate Threshold: all)`,
  );
  console.log(
    `Average ROUGE-1:     ${avgRecall.toFixed(2)} (Gate Threshold: >= ${MIN_ROUGE1_RECALL.toFixed(2)})`,
  );
  console.log(
    `Average Judge Score: ${avgJudge.toFixed(2)}/5 (Gate Threshold: >= ${MIN_JUDGE_SCORE.toFixed(2)})`,
  );
  console.log(
    `CI Quality Gate:     ${gatePassed ? "PASSED - All thresholds are met." : "FAILED - At least one threshold is missed."}`,
  );
  return gatePassed;
}

/** The exit code is what stops a CI job: 0 lets the release go on, 1 does not. */
export function main(testCases = GOLDEN_CASES): number {
  return runEvaluationSuite(testCases) ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
