/**
 * Exercise 17.2 Starter: evaluator-optimizer on a recorded rubric seam.
 *
 * TODO:
 * 1. `evaluatePostmortem` — read the recorded scores/feedback, sum the four
 *    criteria and apply the pass policy.
 * 2. `refinePostmortem` — return the recorded rewrite for the draft.
 * 3. `runOptimizationLoop` — iterate until the recorded evaluation passes or
 *    maxIterations is reached.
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
export const REFINED_DRAFT_1 =
  "The DB crashed. Timeline: 14:00 UTC alerts fired. Root cause: lock contention.";
export const REFINED_DRAFT_2 = "recorded final rewrite";
export const QUALITY_DRAFT = "recorded quality draft";
export const NEUTRAL_DRAFT = "Normal incident draft with some info.";
export const NEUTRAL_REF_1 = "recorded neutral rewrite one";
export const NEUTRAL_REF_2 = "recorded neutral rewrite two";

export const RECORDED_EVALUATIONS: Readonly<
  Record<string, RecordedEvaluation>
> = {};
export const RECORDED_REFINEMENTS: Readonly<Record<string, string>> = {};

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
