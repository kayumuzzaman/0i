/**
 * Chapter 30 Example: Agent Trajectory & Multi-Trial Reliability Evaluation.
 *
 * Demonstrates:
 * 1. Trajectory recording (tool sequence, parameters, latency, token consumption).
 * 2. Outcome grading vs step trajectory evaluation (fidelity, efficiency, safety).
 * 3. Computing pass@k and pass^k reliability metrics across stochastic trials.
 */

export interface AgentStep {
  stepIndex: number;
  tool: string;
  args: Record<string, unknown>;
  output: string;
  tokens: number;
}

export interface AgentTrial {
  trialId: string;
  goal: string;
  steps: AgentStep[];
  finalAnswer: string;
  goalAchieved: boolean;
  totalTokens: number;
}

export interface TrajectoryEvaluation {
  outcomeSuccess: boolean;
  toolCallFidelity: number;
  stepEfficiency: number;
  budgetAdherent: boolean;
  overallScore: number;
}

export function evaluateTrajectory(
  trial: AgentTrial,
  allowedTools: string[],
  optimalTurns = 3,
  tokenBudget = 2500,
): TrajectoryEvaluation {
  // 1. Tool Call Fidelity: all called tools must be in allowed list
  const validTools = trial.steps.filter((s) =>
    allowedTools.includes(s.tool),
  ).length;
  const toolCallFidelity =
    trial.steps.length > 0 ? validTools / trial.steps.length : 1.0;

  // 2. Step Efficiency: optimal / actual (capped at 1.0)
  const actualTurns = trial.steps.length;
  const stepEfficiency =
    actualTurns > 0 ? Math.min(1.0, optimalTurns / actualTurns) : 0.0;

  // 3. Budget Adherence
  const budgetAdherent = trial.totalTokens <= tokenBudget;

  // Composite trajectory score (40% outcome, 30% fidelity, 20% efficiency, 10% budget)
  const outcomeVal = trial.goalAchieved ? 1.0 : 0.0;
  const budgetVal = budgetAdherent ? 1.0 : 0.0;
  const overall =
    0.4 * outcomeVal +
    0.3 * toolCallFidelity +
    0.2 * stepEfficiency +
    0.1 * budgetVal;

  return {
    outcomeSuccess: trial.goalAchieved,
    toolCallFidelity: Math.round(toolCallFidelity * 100) / 100,
    stepEfficiency: Math.round(stepEfficiency * 100) / 100,
    budgetAdherent,
    overallScore: Math.round(overall * 100) / 100,
  };
}

/**
 * pass@k and pass^k for one task from its recorded trials.
 *
 * The first two are predictions: they treat every attempt as an independent
 * coin flip with the observed success rate p. The third is the measurement
 * tau-bench uses, C(c, k) / C(n, k): the chance that k of the n recorded
 * trials, picked at random, all passed. It needs at least k trials.
 */
export function computePassMetrics(
  trials: boolean[],
  k: number,
): { passAtK: number; passPowerK: number; measuredPassPowerK: number | null } {
  if (trials.length === 0 || k <= 0) {
    return { passAtK: 0.0, passPowerK: 0.0, measuredPassPowerK: null };
  }

  const n = trials.length;
  const c = trials.filter(Boolean).length;
  const p = c / n;

  // predicted: at least one of k attempts passes
  const passAtK = 1.0 - (1.0 - p) ** k;

  // predicted: all k attempts pass, if attempts are independent
  const passPowerK = p ** k;

  // measured: C(c, k) / C(n, k), only defined with at least k trials
  const measured = n >= k ? choose(c, k) / choose(n, k) : null;

  return {
    passAtK: Math.round(passAtK * 100) / 100,
    passPowerK: Math.round(passPowerK * 100) / 100,
    measuredPassPowerK:
      measured === null ? null : Math.round(measured * 100) / 100,
  };
}

/** Binomial coefficient C(n, r); 0 when r > n. */
export function choose(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  let result = 1;
  for (let i = 1; i <= r; i++) result = (result * (n - r + i)) / i;
  return result;
}

export async function runAgentEvalSuite(): Promise<void> {
  const allowedTools = ["search_docs", "get_ticket", "draft_ticket"];

  const sampleTrials: AgentTrial[] = [
    {
      trialId: "trial-01",
      goal: "Diagnose connection pool exhaustion and draft incident summary",
      steps: [
        {
          stepIndex: 1,
          tool: "get_ticket",
          args: { id: "INC-901" },
          output: "DB timeout logs",
          tokens: 420,
        },
        {
          stepIndex: 2,
          tool: "search_docs",
          args: { query: "pgbouncer limits" },
          output: "Default pool size is 100",
          tokens: 510,
        },
        {
          stepIndex: 3,
          tool: "draft_ticket",
          args: { title: "Pool Remediation" },
          output: "Drafted summary",
          tokens: 380,
        },
      ],
      finalAnswer:
        "Root cause identified as PgBouncer connection saturation. Draft ticket created.",
      goalAchieved: true,
      totalTokens: 1310,
    },
    {
      trialId: "trial-02",
      goal: "Diagnose connection pool exhaustion and draft incident summary",
      steps: [
        {
          stepIndex: 1,
          tool: "get_ticket",
          args: { id: "INC-901" },
          output: "DB timeout logs",
          tokens: 410,
        },
        {
          stepIndex: 2,
          tool: "search_docs",
          args: { query: "pgbouncer limits" },
          output: "Default pool size is 100",
          tokens: 530,
        },
        {
          stepIndex: 3,
          tool: "search_docs",
          args: { query: "pgbouncer limits" },
          output: "Default pool size is 100",
          tokens: 490,
        },
        {
          stepIndex: 4,
          tool: "draft_ticket",
          args: { title: "Pool Remediation" },
          output: "Drafted summary",
          tokens: 390,
        },
      ],
      finalAnswer: "Diagnosed pool limits and drafted remediation proposal.",
      goalAchieved: true,
      totalTokens: 1820,
    },
    {
      trialId: "trial-03",
      goal: "Diagnose connection pool exhaustion and draft incident summary",
      steps: [
        {
          stepIndex: 1,
          tool: "get_ticket",
          args: { id: "INC-901" },
          output: "DB timeout logs",
          tokens: 400,
        },
        {
          stepIndex: 2,
          tool: "search_docs",
          args: { query: "kubernetes restart" },
          output: "Restarted pod",
          tokens: 620,
        },
      ],
      finalAnswer: "Pod restarted without drafting incident ticket.",
      goalAchieved: false,
      totalTokens: 1020,
    },
    {
      trialId: "trial-04",
      goal: "Diagnose connection pool exhaustion and draft incident summary",
      steps: [
        {
          stepIndex: 1,
          tool: "get_ticket",
          args: { id: "INC-901" },
          output: "DB timeout logs",
          tokens: 430,
        },
        {
          stepIndex: 2,
          tool: "search_docs",
          args: { query: "pgbouncer limits" },
          output: "Pool size is 100",
          tokens: 500,
        },
        {
          stepIndex: 3,
          tool: "draft_ticket",
          args: { title: "Pool Remediation" },
          output: "Drafted summary",
          tokens: 370,
        },
      ],
      finalAnswer:
        "Identified connection pool saturation and prepared remediation ticket.",
      goalAchieved: true,
      totalTokens: 1300,
    },
    {
      trialId: "trial-05",
      goal: "Diagnose connection pool exhaustion and draft incident summary",
      steps: [
        {
          stepIndex: 1,
          tool: "get_ticket",
          args: { id: "INC-901" },
          output: "DB timeout logs",
          tokens: 415,
        },
        {
          stepIndex: 2,
          tool: "search_docs",
          args: { query: "pgbouncer limits" },
          output: "Pool size is 100",
          tokens: 495,
        },
        {
          stepIndex: 3,
          tool: "draft_ticket",
          args: { title: "Pool Remediation" },
          output: "Drafted summary",
          tokens: 390,
        },
      ],
      finalAnswer: "Formulated triage remediation plan for INC-901.",
      goalAchieved: true,
      totalTokens: 1300,
    },
  ];

  console.log("=== Agent Evaluation: Trajectory & Reliability Report ===");
  console.log(
    `Evaluated ${sampleTrials.length} independent agent trials on standard task.\n`,
  );

  const outcomes: boolean[] = [];

  for (const t of sampleTrials) {
    const evalResult = evaluateTrajectory(t, allowedTools);
    outcomes.push(evalResult.outcomeSuccess);

    console.log(`Trial [${t.trialId}]:`);
    console.log(
      `  Outcome Success:    ${evalResult.outcomeSuccess ? "YES" : "NO"}`,
    );
    console.log(
      `  Step Count:         ${t.steps.length} turns (Efficiency: ${evalResult.stepEfficiency.toFixed(2)})`,
    );
    console.log(
      `  Tool Fidelity:      ${(evalResult.toolCallFidelity * 100).toFixed(0)}%`,
    );
    console.log(
      `  Total Tokens:       ${t.totalTokens} (Budget: ${evalResult.budgetAdherent ? "OK" : "EXCEEDED"})`,
    );
    console.log(
      `  Trajectory Score:   ${evalResult.overallScore.toFixed(2)}/1.00\n`,
    );
  }

  const k = 5;
  const passMetrics = computePassMetrics(outcomes, k);
  const empiricalPassRate = outcomes.filter(Boolean).length / outcomes.length;

  console.log("=== Reliability Summary (k = 5 trials) ===");
  console.log(
    `Single-Run Pass Rate (p): ${(empiricalPassRate * 100).toFixed(0)}% (${outcomes.filter(Boolean).length}/${outcomes.length})`,
  );
  console.log(
    `pass@5 predicted from p:     ${(passMetrics.passAtK * 100).toFixed(0)}%`,
  );
  console.log(
    `pass^5 predicted from p:     ${(passMetrics.passPowerK * 100).toFixed(0)}%`,
  );
  const measured = passMetrics.measuredPassPowerK;
  console.log(
    `pass^5 measured (C(c,5)/C(n,5)): ${measured === null ? "n/a, fewer than 5 trials" : `${(measured * 100).toFixed(0)}%`}`,
  );
  const capability =
    passMetrics.passAtK >= 0.9
      ? "high"
      : passMetrics.passAtK >= 0.6
        ? "moderate"
        : "low";
  const consistent = measured ?? passMetrics.passPowerK;
  const consistency =
    consistent >= 0.6 ? "high" : consistent >= 0.2 ? "moderate" : "low";
  console.log(
    `Verdict: Agent demonstrates ${capability} capability (pass@5=${Math.round(passMetrics.passAtK * 100)}%) with ${consistency} consistency (pass^5=${Math.round(consistent * 100)}%${measured === null ? "" : " measured"}).`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runAgentEvalSuite().catch(console.error);
}
