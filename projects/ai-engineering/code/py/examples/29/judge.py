"""Chapter 29's example: an LLM judge, and the numbers that say whether to trust it.

Run it with ``uv run python examples/29/judge.py`` from ``code/py``. The output
is recorded in ``judge.txt``, and the TypeScript twin prints the same lines.

What it does, in order:

1. Builds the judge prompt for one case and prints it, so you can read exactly
   what the judge is asked.
2. Runs two versions of the judge prompt over 24 answers that a person
   labelled pass or fail, split into 12 dev cases (used to improve the prompt)
   and 12 test cases (used only to report).
3. Compares the judge's verdicts with the labels: the confusion matrix, raw
   agreement, Cohen's kappa, the true positive rate and the true negative rate.
4. Measures one bias (length) on the labels, and position consistency on six
   pairwise comparisons asked in both orders.
5. Corrects a raw pass rate for the judge's measured errors, and shows how
   wide that correction is on so few labels.

**Offline by default.** The judge's replies are replayed from
``judge_cases.json``. They are EXAMPLE data written by hand for this book, not
captured from a model. Each recorded reply is keyed by the SHA-256 of the exact
prompt it answers, so changing a prompt without recording again is an error,
not a silent mismatch. With ``LIVE=1`` the replies come from a local model
through the book's shared live switch instead (see Run the code); that mode is
run only by the repository's CI, on a 0.5B stand-in model, and no output is shown.
"""

from __future__ import annotations

import hashlib
import importlib
import json
import math
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, cast

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

FIXTURE = Path(__file__).with_name("judge_cases.json")

# region prompts
JUDGE_V1 = """You are grading one answer from Kestrel's documentation assistant.

Criterion: CORRECT. The answer passes when it gives the facts the reference answer gives for this question. Wording may differ.

Question: {question}
Reference answer: {reference}
Answer to grade: {answer}

Write one sentence of critique, then the verdict.
Reply with JSON only: {"critique": "<one sentence>", "verdict": "pass" or "fail"}"""

JUDGE_V2 = """You are grading one answer from Kestrel's documentation assistant.

Criterion: CORRECT. The answer passes when it gives the facts the reference answer gives for this question. Wording may differ.
It fails when it contradicts the reference, gives a different number, time or condition, or leaves out a fact the question asks for.
Length is not quality. A short answer with the facts passes. A long answer that gets one fact wrong fails.
Check every number and condition in the answer against the reference before you decide.

Question: {question}
Reference answer: {reference}
Answer to grade: {answer}

Write one sentence of critique, then the verdict.
Reply with JSON only: {"critique": "<one sentence>", "verdict": "pass" or "fail"}"""

PAIRWISE = """You are comparing two answers from Kestrel's documentation assistant to the same question.
Pick the answer that is more correct and complete against the reference. Length is not quality.

Question: {question}
Reference answer: {reference}
Answer 1: {first}
Answer 2: {second}

Reply with JSON only: {"winner": "first" or "second"}"""
# endregion prompts

TEMPLATES = {"v1": JUDGE_V1, "v2": JUDGE_V2}


def fill(template: str, values: dict[str, str]) -> str:
    """Replace {name} placeholders; the JSON braces in the template stay as they are."""
    out = template
    for key, value in values.items():
        out = out.replace("{" + key + "}", value)
    return out


def build_judge_prompt(version: str, case: dict[str, Any]) -> str:
    return fill(
        TEMPLATES[version],
        {"question": case["question"], "reference": case["reference"], "answer": case["answer"]},
    )


def build_pairwise_prompt(pair: dict[str, Any], first: str, second: str) -> str:
    return fill(
        PAIRWISE,
        {"question": pair["question"], "reference": pair["reference"], "first": first, "second": second},
    )


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# region parse
def parse_verdict(reply: str) -> str | None:
    """Return "pass" or "fail", or None when the reply is not the JSON we asked for."""
    try:
        data = json.loads(reply)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    fields = cast("dict[str, Any]", data)
    verdict, critique = fields.get("verdict"), fields.get("critique")
    if verdict not in ("pass", "fail") or not isinstance(critique, str) or not critique.strip():
        return None
    return str(verdict)


def parse_winner(reply: str) -> str | None:
    """Return "first" or "second", or None for a reply that is not the JSON we asked for."""
    try:
        data = json.loads(reply)
    except json.JSONDecodeError:
        return None
    winner = cast("dict[str, Any]", data).get("winner") if isinstance(data, dict) else None
    return str(winner) if winner in ("first", "second") else None
# endregion parse


def recorded_judge(recordings: dict[str, Any]) -> Callable[[str, str], str]:
    """Replay a recorded reply, but only for the exact prompt it was recorded for."""

    def ask(key: str, prompt: str) -> str:
        entry = recordings[key]
        if entry["promptSha256"] != sha256(prompt):
            raise RuntimeError(f"recording for {key} is stale: the prompt changed, record it again")
        return entry["reply"]

    return ask


def live_judge() -> Callable[[str, str], str]:
    """LIVE=1: ask a local model through the shared live switch (CI runs it; no output shown)."""
    live = importlib.import_module("shared.live")
    provider = live.provider_from_env()

    def ask(_key: str, prompt: str) -> str:
        return str(live.chat_text(provider, prompt))

    return ask


# region agreement
def confusion(rows: list[tuple[str, str | None]]) -> dict[str, int]:
    """rows are (human, judge) pairs; "pass" is the positive class."""
    m = {"tp": 0, "fn": 0, "tn": 0, "fp": 0, "unparsed": 0}
    for human, judge in rows:
        if judge is None:
            m["unparsed"] += 1
        elif human == "pass":
            m["tp" if judge == "pass" else "fn"] += 1
        else:
            m["tn" if judge == "fail" else "fp"] += 1
    return m


def cohen_kappa(m: dict[str, int]) -> float:
    """Agreement beyond what two raters with these pass rates would reach by chance."""
    n = m["tp"] + m["fn"] + m["tn"] + m["fp"]
    if n == 0:
        return math.nan  # every reply unparsed: nothing to compare
    observed = (m["tp"] + m["tn"]) / n
    human_pass = (m["tp"] + m["fn"]) / n
    judge_pass = (m["tp"] + m["fp"]) / n
    chance = human_pass * judge_pass + (1 - human_pass) * (1 - judge_pass)
    return 1.0 if chance == 1 else (observed - chance) / (1 - chance)
# endregion agreement


def wilson(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return (0.0, 1.0)
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


# region correct
def corrected_pass_rate(observed: float, tpr: float, tnr: float) -> float:
    """Rogan-Gladen: the true pass rate implied by a judge with this TPR and TNR."""
    youden = tpr + tnr - 1
    if youden <= 0:
        raise ValueError("the judge is no better than chance; its pass rate says nothing")
    return min(1.0, max(0.0, (observed + tnr - 1) / youden))
# endregion correct


def pct(x: float) -> str:
    return "n/a" if math.isnan(x) else f"{x * 100:.1f}%"


def fixed3(x: float) -> str:
    return "n/a" if math.isnan(x) else f"{x:.3f}"


def ratio(a: int, b: int) -> float:
    return a / b if b else math.nan


def words(text: str) -> int:
    return len(text.split())


def main() -> int:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    cases = data["cases"]
    live = bool(importlib.import_module("shared.live").is_live())  # LIVE=1, ignored while a test suite runs

    print("=== The judge prompt (v2), filled in for case t09 ===")
    t09 = next(c for c in cases if c["id"] == "t09")
    print(build_judge_prompt("v2", t09))
    print()

    verdicts: dict[str, dict[str, str | None]] = {}
    for version in ("v1", "v2"):
        ask = live_judge() if live else recorded_judge(data["recordings"][version])
        verdicts[version] = {
            c["id"]: parse_verdict(ask(c["id"], build_judge_prompt(version, c))) for c in cases
        }

    print("=== Agreement with the human labels ===")
    print("version split  n  TP FN TN FP unparsed  agree   kappa  TPR    TNR")
    for version in ("v1", "v2"):
        for split in ("dev", "test"):
            rows = [(c["human"], verdicts[version][c["id"]]) for c in cases if c["split"] == split]
            m = confusion(rows)
            scored = m["tp"] + m["fn"] + m["tn"] + m["fp"]
            agree = ratio(m["tp"] + m["tn"], scored)
            tpr = ratio(m["tp"], m["tp"] + m["fn"])
            tnr = ratio(m["tn"], m["tn"] + m["fp"])
            print(
                f"{version}      {split:<5} {len(rows):>2} {m['tp']:>3} {m['fn']:>2} {m['tn']:>2} {m['fp']:>2}"
                f" {m['unparsed']:>8}  {pct(agree):>6} {fixed3(cohen_kappa(m)):>6} {fixed3(tpr)}  {fixed3(tnr)}"
            )
    print()

    print("=== Where each version disagrees with a person ===")
    for version in ("v1", "v2"):
        for c in cases:
            got = verdicts[version][c["id"]]
            if got != c["human"]:
                shown = "unparsed" if got is None else got
                print(f"{version} {c['id']} human={c['human']} judge={shown} ({words(c['answer'])} words): {c['note']}")
    print()

    print("=== Length bias: v1 false passes among answers a person failed ===")
    fails = [c for c in cases if c["human"] == "fail"]
    for label, group in (("long (30+ words)", [c for c in fails if words(c["answer"]) >= 30]),
                         ("short (<30 words)", [c for c in fails if words(c["answer"]) < 30])):
        passed = sum(1 for c in group if verdicts["v1"][c["id"]] == "pass")
        print(f"{label:<18} {passed}/{len(group)} passed by the v1 judge")
    print()

    print("=== Position: six pairs, asked in both orders ===")
    pair_judge = live_judge() if live else recorded_judge(data["pairRecordings"])
    consistent = 0
    agrees = 0
    for pair in data["pairs"]:
        prompts = {
            "ab": build_pairwise_prompt(pair, pair["a"], pair["b"]),
            "ba": build_pairwise_prompt(pair, pair["b"], pair["a"]),
        }
        winners: dict[str, str | None] = {}
        for order, prompt in prompts.items():
            winners[order] = parse_winner(pair_judge(f"{pair['id']}-{order}", prompt))
        pick_ab = {"first": "A", "second": "B"}.get(winners["ab"] or "")
        pick_ba = {"first": "B", "second": "A"}.get(winners["ba"] or "")
        if pick_ab is None or pick_ba is None:
            outcome = "unparsed reply: no verdict"
        elif pick_ab == pick_ba:
            consistent += 1
            agrees += pick_ab == pair["human"]
            outcome = f"{pick_ab} both times (human prefers {pair['human']})"
        else:
            outcome = f"position bias: '{winners['ab']}' both times"
        print(f"{pair['id']}: {outcome}")
    print(f"consistent in both orders: {consistent}/{len(data['pairs'])}; agree with the human when consistent: {agrees}/{consistent}")
    print()

    print("=== Correcting a raw pass rate with the v2 test numbers ===")
    test_rows = [(c["human"], verdicts["v2"][c["id"]]) for c in cases if c["split"] == "test"]
    m = confusion(test_rows)
    tpr = ratio(m["tp"], m["tp"] + m["fn"])
    tnr = ratio(m["tn"], m["tn"] + m["fp"])
    tpr_low, _ = wilson(m["tp"], m["tp"] + m["fn"])
    tnr_low, _ = wilson(m["tn"], m["tn"] + m["fp"])
    observed = 640 / 1000
    print("suppose the judge passes 640 of 1,000 unlabelled answers: raw pass rate 64.0%")
    print(f"TPR {m['tp']}/{m['tp'] + m['fn']} = {fixed3(tpr)} (95% Wilson lower bound {tpr_low:.3f})")
    print(f"TNR {m['tn']}/{m['tn'] + m['fp']} = {fixed3(tnr)} (95% Wilson lower bound {tnr_low:.3f})")
    if not (tpr + tnr - 1 > 0 and tpr + tnr_low - 1 > 0):
        print("this judge is no better than chance on these labels: no correction is possible")
        return 0
    print(f"corrected pass rate at the point estimates: {pct(corrected_pass_rate(observed, tpr, tnr))}")
    print(f"corrected pass rate if TNR is at its lower bound: {pct(corrected_pass_rate(observed, tpr, tnr_low))}")
    print(f"corrected pass rate if TPR is at its lower bound: {pct(corrected_pass_rate(observed, tpr_low, tnr))}")
    print("twelve labels cannot pin the judge down: label more before you trust the correction")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
