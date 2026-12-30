/**
 * Exercise 17.2 Starter: evaluator-optimizer on a recorded rubric seam.
 *
 * TODO:
 * 1. `evaluatePostmortem` — read the recorded scores/feedback, sum the four
 *    criteria and apply the pass policy.
 * 2. `refinePostmortem` — return the recorded rewrite for the draft.
 * 3. `runOptimizationLoop` — iterate until the recorded evaluation passes or
 *    maxIterations is reached. At the cap, `finalDraft` is the draft with the
 *    highest total score, and the newer one on a tie.
 */

import { MockAgentProvider } from "../../../shared/agents/index.ts";

export interface RubricScores {
  accuracy: number;
  completeness: number;
  clarity: number;
  actionability: number;
}
export interface RubricEvaluation {
  scores: RubricScores;
  totalScore: number;
  passed: boolean;
  feedback: string[];
}
export interface IterationRecord {
  iteration: number;
  draft: string;
  totalScore: number;
  scores: RubricScores;
  feedback: string[];
}
export interface OptimizationRun {
  finalDraft: string;
  converged: boolean;
  iterations: number;
  history: IterationRecord[];
}
export interface RecordedEvaluation {
  scores: RubricScores;
  feedback: string[];
}

export const FLAWED_DRAFT =
  "The DB crashed. It was human error by on-call engineer.";
/** The recorded model replies, given: the tests read them from this file, so leave them as they are. */
export const REFINED_DRAFT_1 =
  "The DB crashed. Timeline: 14:00 UTC alerts fired. Root cause: lock contention.";
export const REFINED_DRAFT_2 = `# Incident Summary
## Timeline
- 14:00 UTC: Alerts fired
- 14:30 UTC: Service recovered
## Root Cause
Connection pool exhaustion under write spike.
## Impact
50 customers affected with elevated latency.
## Action Items
- Deploy pool limits (Owner: @database-team, ETA: Q4)`;
export const QUALITY_DRAFT = `# Incident Summary
## Timeline
- 10:00 UTC: Anomaly detected
- 10:15 UTC: Mitigated
## Root Cause
Connection pool exhaustion during spike.
## Impact
50 customers affected with elevated latency.
## Action Items
- Deploy connection pool limits (Owner: @database-team, ETA: Q4)
The postmortem is blameless and verified.`;
export const NEUTRAL_DRAFT = "Normal incident draft with some info.";
export const NEUTRAL_REF_1 =
  "Normal incident draft with some info. Timeline: 14:00 UTC.";
export const NEUTRAL_REF_2 =
  "Normal incident draft with some info. Timeline: 14:00 UTC. Impact: 50 customers.";

export const RECORDED_EVALUATIONS: Readonly<
  Record<string, RecordedEvaluation>
> = {
  [FLAWED_DRAFT]: {
    scores: { accuracy: 3, completeness: 1, clarity: 2, actionability: 1 },
    feedback: [
      "Accuracy: Replace individual blame with systemic root cause analysis.",
      "Completeness: Ensure timeline, root cause, impact and preventative actions are present.",
      "Actionability: Assign concrete action items with owners.",
    ],
  },
  [REFINED_DRAFT_1]: {
    scores: { accuracy: 4, completeness: 3, clarity: 3, actionability: 3 },
    feedback: [
      "Clarity: Structure the postmortem with clear headers.",
      "Actionability: Assign concrete owners and completion targets.",
    ],
  },
  [REFINED_DRAFT_2]: {
    scores: { accuracy: 4, completeness: 4, clarity: 4, actionability: 4 },
    feedback: [],
  },
  [QUALITY_DRAFT]: {
    scores: { accuracy: 4, completeness: 4, clarity: 4, actionability: 4 },
    feedback: [],
  },
  [NEUTRAL_DRAFT]: {
    scores: { accuracy: 3, completeness: 3, clarity: 3, actionability: 3 },
    feedback: ["Completeness: Add a customer impact statement."],
  },
  [NEUTRAL_REF_1]: {
    scores: { accuracy: 3, completeness: 3, clarity: 3, actionability: 3 },
    feedback: ["Actionability: Assign a concrete owner."],
  },
  [NEUTRAL_REF_2]: {
    scores: { accuracy: 3, completeness: 3, clarity: 3, actionability: 3 },
    feedback: ["Actionability: Add a completion target."],
  },
};
export const RECORDED_REFINEMENTS: Readonly<Record<string, string>> = {
  [FLAWED_DRAFT]: REFINED_DRAFT_1,
  [REFINED_DRAFT_1]: REFINED_DRAFT_2,
  [NEUTRAL_DRAFT]: NEUTRAL_REF_1,
  [NEUTRAL_REF_1]: NEUTRAL_REF_2,
};

export class RecordedRubricProvider {
  public readonly calls: string[] = [];

  constructor(
    private readonly evaluations: Readonly<
      Record<string, RecordedEvaluation>
    > = RECORDED_EVALUATIONS,
    private readonly refinements: Readonly<
      Record<string, string>
    > = RECORDED_REFINEMENTS,
  ) {}

  private async replay(key: string, fixture: unknown): Promise<string> {
    const response = await new MockAgentProvider([
      { role: "assistant", content: JSON.stringify(fixture) },
    ]).generateNext([{ role: "user", content: key }]);
    return response.content;
  }

  async evaluate(draft: string): Promise<RecordedEvaluation> {
    this.calls.push(`evaluate:${draft}`);
    const fixture = this.evaluations[draft];
    if (!fixture) throw new Error(`No recorded evaluation for draft: ${draft}`);
    return JSON.parse(await this.replay(draft, fixture)) as RecordedEvaluation;
  }

  async refine(draft: string, feedback: readonly string[]): Promise<string> {
    this.calls.push(`refine:${draft}`);
    const fixture = this.refinements[draft];
    if (fixture === undefined) {
      throw new Error(
        `No recorded refinement for draft: ${draft}. Feedback: ${feedback.join("; ")}`,
      );
    }
    return JSON.parse(await this.replay(draft, fixture)) as string;
  }
}

export function createRecordedRubricProvider(
  evaluations: Readonly<
    Record<string, RecordedEvaluation>
  > = RECORDED_EVALUATIONS,
  refinements: Readonly<Record<string, string>> = RECORDED_REFINEMENTS,
): RecordedRubricProvider {
  return new RecordedRubricProvider(evaluations, refinements);
}

export async function evaluatePostmortem(
  draft: string,
  targetScore = 16,
  provider: RecordedRubricProvider = createRecordedRubricProvider(),
): Promise<RubricEvaluation> {
  void draft;
  void targetScore;
  void provider;
  throw new Error("TODO: implement evaluatePostmortem in Exercise 17.2");
}

export async function refinePostmortem(
  draft: string,
  feedback: readonly string[],
  provider: RecordedRubricProvider = createRecordedRubricProvider(),
): Promise<string> {
  void draft;
  void feedback;
  void provider;
  throw new Error("TODO: implement refinePostmortem in Exercise 17.2");
}

export async function runOptimizationLoop(
  initialDraft: string,
  targetScore = 16,
  maxIterations = 4,
  provider: RecordedRubricProvider = createRecordedRubricProvider(),
): Promise<OptimizationRun> {
  void initialDraft;
  void targetScore;
  void maxIterations;
  void provider;
  throw new Error("TODO: implement runOptimizationLoop in Exercise 17.2");
}
