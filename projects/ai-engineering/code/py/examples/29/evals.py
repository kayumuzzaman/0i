"""Chapter 29 Example: Production Evaluation Pipeline for LLM Applications.

Demonstrates:
1. Deterministic evaluators (required keywords, prohibited phrases).
2. Reference-based overlap metrics (ROUGE-1 unigram recall and precision).
3. The place of an LLM judge. mock_llm_judge calls no model: it is a stand-in.
4. CI evaluation gate: exit code 1 when a result misses its threshold.
"""

from __future__ import annotations

import re
import sys
from dataclasses import dataclass

# The gate: the averages must reach these, and no answer may break a rule.
MIN_ROUGE1_RECALL = 0.7
MIN_JUDGE_SCORE = 4


@dataclass
class TestCase:
    id: str
    input: str
    reference: str
    actual: str


@dataclass
class EvalResult:
    test_id: str
    deterministic_passed: bool
    rouge1_recall: float
    judge_score: int
    passed: bool


@dataclass
class RougeScores:
    recall: float
    precision: float
    f1: float


def evaluate_deterministic(
    actual: str, required_terms: list[str], prohibited_terms: list[str]
) -> bool:
    lower = actual.lower()
    has_all_required = all(term.lower() in lower for term in required_terms)
    has_no_prohibited = not any(term.lower() in lower for term in prohibited_terms)
    return has_all_required and has_no_prohibited


def compute_rouge1(actual: str, reference: str) -> RougeScores:
    def tokenize(s: str) -> list[str]:
        cleaned = re.sub(r"[^a-z0-9\s]", " ", s.lower())
        return [w for w in cleaned.split() if w]

    act_tokens = tokenize(actual)
    ref_tokens = tokenize(reference)

    if not act_tokens or not ref_tokens:
        return RougeScores(0.0, 0.0, 0.0)

    ref_counts: dict[str, int] = {}
    for t in ref_tokens:
        ref_counts[t] = ref_counts.get(t, 0) + 1

    act_counts: dict[str, int] = {}
    for t in act_tokens:
        act_counts[t] = act_counts.get(t, 0) + 1

    overlap = 0
    for token, act_count in act_counts.items():
        ref_count = ref_counts.get(token, 0)
        overlap += min(act_count, ref_count)

    recall = overlap / len(ref_tokens)
    precision = overlap / len(act_tokens)
    f1 = (2 * recall * precision) / (recall + precision) if recall + precision > 0 else 0.0

    return RougeScores(
        recall=round(recall, 2),
        precision=round(precision, 2),
        f1=round(f1, 2),
    )


def mock_llm_judge(input_text: str, actual: str, reference: str) -> tuple[int, str]:
    """Calls no model. It turns the ROUGE-1 recall into a score and a fixed sentence,
    so it says nothing that the recall did not say. A real judge sends the input,
    the answer and a rubric to a model.
    """
    rouge = compute_rouge1(actual, reference)
    if rouge.recall >= 0.8 and len(actual) > 20:
        return (5, "Answer is factually grounded, complete, and directly answers the query.")
    if rouge.recall >= 0.5:
        return (4, "Answer is mostly accurate with minor terminology variations.")
    return (2, "Answer omitted key requirements from the reference specification.")


GOLDEN_CASES = [
    TestCase(
        id="TC-01",
        input="What is Kestrel's API rate limit for standard tier teams?",
        reference="Standard tier teams have a rate limit of 100 requests per minute with burst up to 150.",
        actual="Standard tier teams have a rate limit of 100 requests per minute with burst up to 150 requests.",
    ),
    TestCase(
        id="TC-02",
        input="How are credentials managed in Kestrel sandboxes?",
        reference="Sandboxes receive ephemeral scoped tokens with a 15-minute time-to-live and read-only access.",
        actual="Sandboxes receive ephemeral scoped tokens with a 15-minute time-to-live and strictly read-only access.",
    ),
    TestCase(
        id="TC-03",
        input="Where do I configure incident notification channels?",
        reference="Configure alert routing under Settings > Team Integrations > Notification Rules.",
        actual="Configure alert routing under Settings > Team Integrations > Notification Rules to dispatch to Slack.",
    ),
]


def run_evaluation_suite(test_cases: list[TestCase] = GOLDEN_CASES) -> bool:
    """Prints the report and returns True when the gate passed."""
    print("=== Kestrel Production Evaluation Suite ===")
    print(f"Running evaluation across {len(test_cases)} golden test cases...\n")

    results: list[EvalResult] = []

    for tc in test_cases:
        term_map = {"TC-01": "100", "TC-02": "ephemeral", "TC-03": "settings"}
        det_pass = evaluate_deterministic(
            tc.actual,
            [term_map[tc.id]],
            ["as an ai language model", "sorry, but"],
        )

        rouge = compute_rouge1(tc.actual, tc.reference)
        score, reasoning = mock_llm_judge(tc.input, tc.actual, tc.reference)
        passed = det_pass and rouge.recall >= MIN_ROUGE1_RECALL and score >= MIN_JUDGE_SCORE

        results.append(
            EvalResult(
                test_id=tc.id,
                deterministic_passed=det_pass,
                rouge1_recall=rouge.recall,
                judge_score=score,
                passed=passed,
            )
        )

        print(f"Test [{tc.id}]:")
        print(f"  Deterministic Rules: {'PASS' if det_pass else 'FAIL'}")
        print(f"  ROUGE-1 Recall:      {rouge.recall:.2f} (F1: {rouge.f1:.2f})")
        print(f"  LLM Judge Score:     {score}/5 ({reasoning})")
        print(f"  Outcome:             {'PASSED' if passed else 'FAILED'}\n")

    pass_count = sum(1 for r in results if r.passed)
    rules_count = sum(1 for r in results if r.deterministic_passed)
    avg_recall = sum(r.rouge1_recall for r in results) / len(results)
    avg_judge = sum(r.judge_score for r in results) / len(results)
    gate_passed = (
        rules_count == len(results)
        and avg_recall >= MIN_ROUGE1_RECALL
        and avg_judge >= MIN_JUDGE_SCORE
    )

    print("=== CI Evaluation Gate Report ===")
    print(f"Total Test Cases:    {len(results)}")
    print(f"Passing Cases:       {pass_count}/{len(results)} ({round((pass_count / len(results)) * 100)}%)")
    print(f"Deterministic Rules: {rules_count}/{len(results)} (Gate Threshold: all)")
    print(f"Average ROUGE-1:     {avg_recall:.2f} (Gate Threshold: >= {MIN_ROUGE1_RECALL:.2f})")
    print(f"Average Judge Score: {avg_judge:.2f}/5 (Gate Threshold: >= {MIN_JUDGE_SCORE:.2f})")
    verdict = "PASSED - All thresholds are met." if gate_passed else "FAILED - At least one threshold is missed."
    print(f"CI Quality Gate:     {verdict}")
    return gate_passed


def main(test_cases: list[TestCase] = GOLDEN_CASES) -> int:
    """The exit code is what stops a CI job: 0 lets the release go on, 1 does not."""
    return 0 if run_evaluation_suite(test_cases) else 1


if __name__ == "__main__":
    sys.exit(main())
