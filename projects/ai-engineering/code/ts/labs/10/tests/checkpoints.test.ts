import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Evaluate from "../solution/evaluate.ts";
import type * as Metrics from "../solution/metrics.ts";
import type * as Prompt from "../solution/prompt.ts";
import type * as Triage from "../solution/triage.ts";

const evaluate = await load<typeof Evaluate>("evaluate");
const triage = await load<typeof Triage>("triage");
const metrics = await load<typeof Metrics>("metrics");
const prompt = await load<typeof Prompt>("prompt");

/**
 * Checkpoint 1: the lab works offline, from the recordings only.
 *
 * No API key, no network, no provider: `classify` replays a recording and
 * refuses a ticket it has no recording for.
 */
it("works with recordings only", async () => {
  expect(triage.TICKETS.length).toBeGreaterThan(0);
  for (const ticket of triage.TICKETS) {
    const answer = triage.classify(ticket.text);
    expect(typeof answer.label).toBe("string");
    expect(answer.label.length).toBeGreaterThan(0);
    expect(answer.confidence).toBeGreaterThanOrEqual(0);
    expect(answer.confidence).toBeLessThanOrEqual(1);
  }
  // A ticket with no recording is an error, not a guess.
  expect(() => triage.classify("a ticket nobody recorded")).toThrow(
    /no recording/,
  );
  // The whole lab runs: prompt, scores and versions.
  const { prompt: built, report, versions } = evaluate.runLab();
  expect(built.text.length).toBeGreaterThan(0);
  expect(report.total).toBe(triage.TICKETS.length);
  expect(versions.length).toBeGreaterThanOrEqual(2);
});

/**
 * Checkpoint 2: the prompt builder puts the sections in order and drops the
 * empty ones.
 */
it("orders the sections", () => {
  const built = prompt.buildPrompt({
    role: "You are a triage assistant.",
    task: "Classify the ticket.",
    context: "Kestrel is a ticketing system.",
    examples: [{ input: "It crashes.", output: "bug" }],
    constraints: ["One label."],
    outputFormat: '{"label": "bug"}',
  });
  expect(built.sections.map((section) => section.name)).toEqual([
    "ROLE",
    "TASK",
    "CONTEXT",
    "EXAMPLES",
    "CONSTRAINTS",
    "OUTPUT FORMAT",
  ]);
  // The sections appear in that order in the text too.
  const positions = built.sections.map((section) =>
    built.text.indexOf(section.heading),
  );
  for (let i = 1; i < positions.length; i += 1) {
    expect(positions[i]).toBeGreaterThan(positions[i - 1] as number);
  }
  // A missing or empty part contributes no section.
  const sparse = prompt.buildPrompt({
    task: "Classify the ticket.",
    role: "  ",
  });
  expect(sparse.sections.map((section) => section.name)).toEqual(["TASK"]);
  expect(sparse.text).not.toContain("ROLE");
  // The token count is the estimate of the whole prompt, and the cost follows
  // the price.
  expect(built.tokens).toBeGreaterThan(0);
  const priced = prompt.buildPrompt(
    { task: "Classify the ticket." },
    { pricePerMillionTokens: 3 },
  );
  expect(priced.estimatedCost).toBeCloseTo((priced.tokens / 1_000_000) * 3, 12);
  expect(
    prompt.buildPrompt({ task: "Classify the ticket." }).estimatedCost,
  ).toBe(0);
});

/**
 * Checkpoint 3: the structured output parses into its fields, and anything else
 * is an error.
 */
it("parses structured output", () => {
  const parsed = triage.parseStructuredOutput(
    '{"label": "bug", "confidence": 0.94, "reason": "A crash is a defect."}',
  );
  expect(parsed).toEqual({
    label: "bug",
    confidence: 0.94,
    reason: "A crash is a defect.",
  });
  // Not JSON.
  expect(() => triage.parseStructuredOutput("bug")).toThrow(/not JSON/);
  // JSON, but not an object.
  expect(() => triage.parseStructuredOutput('["bug"]')).toThrow(
    /not a JSON object/,
  );
  // An object with a missing field.
  expect(() => triage.parseStructuredOutput('{"label": "bug"}')).toThrow(
    /confidence/,
  );
  expect(() =>
    triage.parseStructuredOutput('{"label": "bug", "confidence": "high"}'),
  ).toThrow(/confidence/);
  expect(() =>
    triage.parseStructuredOutput(
      '{"label": "", "confidence": 1, "reason": "x"}',
    ),
  ).toThrow(/label/);
});

/**
 * Checkpoint 4: the metrics match values a reader can work out on paper.
 *
 * The twelve recorded tickets give, for the class "bug":
 *   4 actual bugs predicted bug        (tp = 4)
 *   1 actual bug predicted question    (fn = 1)
 *   0 non-bugs predicted bug           (fp = 0)
 *   7 non-bugs predicted non-bug       (tn = 7)
 * so accuracy = 10 / 12, precision = 4 / 4 = 1, recall = 4 / 5 = 0.8 and
 * F1 = 8 / 9.
 */
it("matches hand-computed values", () => {
  const pairs = evaluate.scorePairs();
  expect(pairs).toHaveLength(12);
  expect(metrics.countsFor(pairs, "bug")).toEqual({
    tp: 4,
    fp: 0,
    fn: 1,
    tn: 7,
  });
  expect(metrics.accuracy(pairs)).toBeCloseTo(10 / 12, 12);
  expect(metrics.precision(pairs, "bug")).toBeCloseTo(1, 12);
  expect(metrics.recall(pairs, "bug")).toBeCloseTo(4 / 5, 12);
  expect(metrics.f1(pairs, "bug")).toBeCloseTo(8 / 9, 12);

  // The confusion matrix, with the true labels down the rows and the columns
  // in the order bug, feature-request, question.
  const matrix = metrics.confusionMatrix(pairs, [
    "bug",
    "feature-request",
    "question",
  ]);
  expect(matrix.classes).toEqual(["bug", "feature-request", "question"]);
  expect(matrix.counts).toEqual([
    [4, 0, 1],
    [0, 4, 0],
    [0, 1, 2],
  ]);
  expect(matrix.total).toBe(12);
  expect(matrix.accuracy).toBeCloseTo(10 / 12, 12);
  // macro F1 = (8/9 + 8/9 + 2/3) / 3
  expect(matrix.macroF1).toBeCloseTo((8 / 9 + 8 / 9 + 2 / 3) / 3, 12);

  // An empty set scores 0, never NaN.
  expect(metrics.accuracy([])).toBe(0);
  expect(metrics.precision([], "bug")).toBe(0);
  expect(metrics.recall([], "bug")).toBe(0);
  expect(metrics.f1([], "bug")).toBe(0);
});

/**
 * Checkpoint 5: the prompt registry keeps a version history.
 *
 * Registering the same content again does not create a duplicate; different
 * content adds the next version and keeps the earlier ones.
 */
it("keeps the prompt versions", () => {
  const registry = new prompt.PromptRegistry();
  const first = registry.register("triage", { task: "Classify the ticket." });
  expect(first.version).toBe(1);
  expect(first.hash).toMatch(/^[0-9a-f]{16}$/);
  const again = registry.register("triage", { task: "Classify the ticket." });
  expect(again.version).toBe(1);
  expect(again.hash).toBe(first.hash);
  const second = registry.register("triage", {
    task: "Classify the ticket and explain why.",
  });
  expect(second.version).toBe(2);
  expect(second.hash).not.toBe(first.hash);
  expect(registry.list("triage")).toHaveLength(2);
  expect(registry.count("triage")).toBe(2);
  expect(registry.get("triage")?.version).toBe(2);
  expect(registry.get("triage", 1)?.hash).toBe(first.hash);
  expect(registry.ids()).toEqual(["triage"]);
});
