"""Chapter 30 Example: Agent Trajectory & Multi-Trial Reliability Evaluation.

Demonstrates:
1. Trajectory recording (tool sequence, parameters, latency, token consumption).
2. Outcome grading vs step trajectory evaluation (fidelity, efficiency, safety).
3. Computing pass@k and pass^k reliability metrics across stochastic trials.
"""

from __future__ import annotations

import math

from dataclasses import dataclass
from typing import Any


@dataclass
class AgentStep:
    step_index: int
    tool: str
    args: dict[str, Any]
    output: str
    tokens: int


@dataclass
class AgentTrial:
    trial_id: str
    goal: str
    steps: list[AgentStep]
    final_answer: str
    goal_achieved: bool
    total_tokens: int


@dataclass
class TrajectoryEvaluation:
    outcome_success: bool
    tool_call_fidelity: float
    step_efficiency: float
    budget_adherent: bool
    overall_score: float


@dataclass
class PassMetrics:
    pass_at_k: float
    pass_power_k: float
    measured_pass_power_k: float | None = None


def evaluate_trajectory(
    trial: AgentTrial,
    allowed_tools: list[str],
    optimal_turns: int = 3,
    token_budget: int = 2500,
) -> TrajectoryEvaluation:
    # 1. Tool Call Fidelity
    valid_tools = sum(1 for s in trial.steps if s.tool in allowed_tools)
    tool_call_fidelity = (
        valid_tools / len(trial.steps) if trial.steps else 1.0
    )

    # 2. Step Efficiency
    actual_turns = len(trial.steps)
    step_efficiency = min(1.0, optimal_turns / actual_turns) if actual_turns > 0 else 0.0

    # 3. Budget Adherence
    budget_adherent = trial.total_tokens <= token_budget

    outcome_val = 1.0 if trial.goal_achieved else 0.0
    budget_val = 1.0 if budget_adherent else 0.0
    overall = (
        0.4 * outcome_val
        + 0.3 * tool_call_fidelity
        + 0.2 * step_efficiency
        + 0.1 * budget_val
    )

    return TrajectoryEvaluation(
        outcome_success=trial.goal_achieved,
        tool_call_fidelity=round(tool_call_fidelity, 2),
        step_efficiency=round(step_efficiency, 2),
        budget_adherent=budget_adherent,
        overall_score=round(overall, 2),
    )


def compute_pass_metrics(trials: list[bool], k: int) -> PassMetrics:
    """pass@k and pass^k for one task from its recorded trials.

    The first two are predictions: they treat every attempt as an independent
    coin flip with the observed success rate p. The third is the measurement
    tau-bench uses, C(c, k) / C(n, k): the chance that k of the n recorded
    trials, picked at random, all passed. It needs at least k trials.
    """
    if not trials or k <= 0:
        return PassMetrics(pass_at_k=0.0, pass_power_k=0.0)

    n = len(trials)
    c = sum(1 for t in trials if t)
    p = c / n
    pass_at_k = 1.0 - ((1.0 - p) ** k)  # predicted: at least one of k passes
    pass_power_k = p**k  # predicted: all k pass, if attempts are independent
    measured = math.comb(c, k) / math.comb(n, k) if n >= k else None

    return PassMetrics(
        pass_at_k=round(pass_at_k, 2),
        pass_power_k=round(pass_power_k, 2),
        measured_pass_power_k=None if measured is None else round(measured, 2),
    )


def run_agent_eval_suite() -> None:
    allowed_tools = ["search_docs", "get_ticket", "draft_ticket"]

    sample_trials = [
        AgentTrial(
            trial_id="trial-01",
            goal="Diagnose connection pool exhaustion and draft incident summary",
            steps=[
                AgentStep(step_index=1, tool="get_ticket", args={"id": "INC-901"}, output="DB timeout logs", tokens=420),
                AgentStep(step_index=2, tool="search_docs", args={"query": "pgbouncer limits"}, output="Default pool size is 100", tokens=510),
                AgentStep(step_index=3, tool="draft_ticket", args={"title": "Pool Remediation"}, output="Drafted summary", tokens=380),
            ],
            final_answer="Root cause identified as PgBouncer connection saturation. Draft ticket created.",
            goal_achieved=True,
            total_tokens=1310,
        ),
        AgentTrial(
            trial_id="trial-02",
            goal="Diagnose connection pool exhaustion and draft incident summary",
            steps=[
                AgentStep(step_index=1, tool="get_ticket", args={"id": "INC-901"}, output="DB timeout logs", tokens=410),
                AgentStep(step_index=2, tool="search_docs", args={"query": "pgbouncer limits"}, output="Default pool size is 100", tokens=530),
                AgentStep(step_index=3, tool="search_docs", args={"query": "pgbouncer limits"}, output="Default pool size is 100", tokens=490),
                AgentStep(step_index=4, tool="draft_ticket", args={"title": "Pool Remediation"}, output="Drafted summary", tokens=390),
            ],
            final_answer="Diagnosed pool limits and drafted remediation proposal.",
            goal_achieved=True,
            total_tokens=1820,
        ),
        AgentTrial(
            trial_id="trial-03",
            goal="Diagnose connection pool exhaustion and draft incident summary",
            steps=[
                AgentStep(step_index=1, tool="get_ticket", args={"id": "INC-901"}, output="DB timeout logs", tokens=400),
                AgentStep(step_index=2, tool="search_docs", args={"query": "kubernetes restart"}, output="Restarted pod", tokens=620),
            ],
            final_answer="Pod restarted without drafting incident ticket.",
            goal_achieved=False,
            total_tokens=1020,
        ),
        AgentTrial(
            trial_id="trial-04",
            goal="Diagnose connection pool exhaustion and draft incident summary",
            steps=[
                AgentStep(step_index=1, tool="get_ticket", args={"id": "INC-901"}, output="DB timeout logs", tokens=430),
                AgentStep(step_index=2, tool="search_docs", args={"query": "pgbouncer limits"}, output="Pool size is 100", tokens=500),
                AgentStep(step_index=3, tool="draft_ticket", args={"title": "Pool Remediation"}, output="Drafted summary", tokens=370),
            ],
            final_answer="Identified connection pool saturation and prepared remediation ticket.",
            goal_achieved=True,
            total_tokens=1300,
        ),
        AgentTrial(
            trial_id="trial-05",
            goal="Diagnose connection pool exhaustion and draft incident summary",
            steps=[
                AgentStep(step_index=1, tool="get_ticket", args={"id": "INC-901"}, output="DB timeout logs", tokens=415),
                AgentStep(step_index=2, tool="search_docs", args={"query": "pgbouncer limits"}, output="Pool size is 100", tokens=495),
                AgentStep(step_index=3, tool="draft_ticket", args={"title": "Pool Remediation"}, output="Drafted summary", tokens=390),
            ],
            final_answer="Formulated triage remediation plan for INC-901.",
            goal_achieved=True,
            total_tokens=1300,
        ),
    ]

    print("=== Agent Evaluation: Trajectory & Reliability Report ===")
    print(f"Evaluated {len(sample_trials)} independent agent trials on standard task.\n")

    outcomes: list[bool] = []

    for t in sample_trials:
        eval_result = evaluate_trajectory(t, allowed_tools)
        outcomes.append(eval_result.outcome_success)

        print(f"Trial [{t.trial_id}]:")
        print(f"  Outcome Success:    {'YES' if eval_result.outcome_success else 'NO'}")
        print(f"  Step Count:         {len(t.steps)} turns (Efficiency: {eval_result.step_efficiency:.2f})")
        print(f"  Tool Fidelity:      {int(eval_result.tool_call_fidelity * 100)}%")
        print(f"  Total Tokens:       {t.total_tokens} (Budget: {'OK' if eval_result.budget_adherent else 'EXCEEDED'})")
        print(f"  Trajectory Score:   {eval_result.overall_score:.2f}/1.00\n")

    k = 5
    pass_metrics = compute_pass_metrics(outcomes, k)
    success_count = sum(1 for o in outcomes if o)
    empirical_pass_rate = success_count / len(outcomes)

    print("=== Reliability Summary (k = 5 trials) ===")
    print(f"Single-Run Pass Rate (p): {int(empirical_pass_rate * 100)}% ({success_count}/{len(outcomes)})")
    print(f"pass@5 predicted from p:     {int(pass_metrics.pass_at_k * 100)}%")
    print(f"pass^5 predicted from p:     {int(pass_metrics.pass_power_k * 100)}%")
    measured = pass_metrics.measured_pass_power_k
    print(f"pass^5 measured (C(c,5)/C(n,5)): {'n/a, fewer than 5 trials' if measured is None else f'{int(measured * 100)}%'}")
    capability = "high" if pass_metrics.pass_at_k >= 0.9 else "moderate" if pass_metrics.pass_at_k >= 0.6 else "low"
    consistent = pass_metrics.pass_power_k if measured is None else measured
    consistency = "high" if consistent >= 0.6 else "moderate" if consistent >= 0.2 else "low"
    print(f"Verdict: Agent demonstrates {capability} capability (pass@5={round(pass_metrics.pass_at_k * 100)}%) with {consistency} consistency (pass^5={round(consistent * 100)}%{'' if measured is None else ' measured'}).")


if __name__ == "__main__":
    run_agent_eval_suite()
