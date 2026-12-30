"""Chapter 17: five workflow patterns over the Kestrel dataset (Python track).

Regions the chapter shows: model, chain, route, parallel, orchestrate, evaluate.
Your code owns the control flow in every pattern; the model fills in steps.
The model is a keyed recording: each reply is stored under the step that asks for
it and the record it is about, and a request nobody recorded is refused. The
incident, issue and route data are real rows from the shipped Kestrel files. No
network, key or model is involved.
Run: uv run python examples/17/workflows.py. The output matches the TypeScript twin.
"""

from __future__ import annotations

import asyncio
import csv
import json
import re
from collections import Counter
from collections.abc import Callable
from pathlib import Path
from typing import Any

KESTREL = Path(__file__).resolve().parents[3] / "shared" / "kestrel"


def lines(name: str) -> list[str]:
    text = (KESTREL / name).read_text(encoding="utf-8")
    return [line for line in text.splitlines() if line.strip() and not line.startswith("#")]


INCIDENTS = {r["id"]: r for r in csv.DictReader(lines("incidents.csv"))}
ISSUES = {d["id"]: d for d in (json.loads(line) for line in lines("issues.jsonl"))}


# region model
class KeyedModel:
    """A recording keyed by step and subject. Unrecorded requests fail closed."""

    def __init__(self, replies: dict[str, str]) -> None:
        self.calls = 0
        self._replies = replies

    async def ask(self, step: str, subject: str, prompt: str) -> str:
        key = f"{step}:{subject}"
        if key not in self._replies:
            raise LookupError(f"unrecorded request {key}")
        if subject not in prompt:
            raise ValueError(f"the prompt for {key} does not mention {subject}")
        self.calls += 1
        return self._replies[key]
# endregion model


# EXAMPLE: every reply below was written by hand for this book.
REPLIES = {
    "extract:KES-INCIDENT-008": '{"severity":"SEV2","tenant":"kestrel-commerce","symptom":"enables Pay again"}',
    "extract:KES-INCIDENT-004": '{"severity":"critical","tenant":"kestrel-platform","symptom":"still appears in the vector index"}',
    "plan:KES-INCIDENT-008": "Recover the session and block submit until the pending payment is reconciled.",
    "route:KES-ISSUE-005": '{"route":"finance","confidence":0.93}',
    "route:KES-ISSUE-004": '{"route":"security","confidence":0.97}',
    "route:KES-ISSUE-009": '{"route":"engineering","confidence":0.88}',
    "route:KES-ISSUE-006": '{"route":"support","confidence":0.55}',
    "impact:KES-INCIDENT-008": "Checkout customers saw a failure and could pay twice.",
    "cause:KES-INCIDENT-008": "A delayed response was shown as failure while the payment was still pending.",
    "next:KES-INCIDENT-008": "Block submit until reconciliation; recover open sessions.",
    "vote-1:KES-INCIDENT-009": "yes",
    "vote-2:KES-INCIDENT-009": "yes",
    "vote-3:KES-INCIDENT-009": "no",
    "vote-4:KES-INCIDENT-009": "yes",
    "vote-5:KES-INCIDENT-009": "yes",
    "vote-1:KES-INCIDENT-003": "yes",
    "vote-2:KES-INCIDENT-003": "no",
    "vote-3:KES-INCIDENT-003": "no",
    "vote-4:KES-INCIDENT-003": "yes",
    "vote-5:KES-INCIDENT-003": "no",
    "planner:KES-INCIDENT-004": '["incident KES-INCIDENT-004","owner KES-ISSUE-004","draft"]',
    "replanner:KES-INCIDENT-004": '["issue KES-ISSUE-004","draft"]',
    "draft:KES-INCIDENT-004": "Handoff: KES-INCIDENT-004 (SEV2, 70 min) is routed to security; tombstone every derived copy next.",
    "write-1:KES-INCIDENT-010": "Update 1: a Platform group opened a Commerce note. We are investigating.",
    "write-2:KES-INCIDENT-010": "Update 2 at 14:20 UTC: a Platform group opened a Commerce note; 710 requests affected. We are investigating.",
    "write-3:KES-INCIDENT-010": "Update 3 at 14:20 UTC: a Platform group opened a Commerce note; 710 requests affected. "
    "Next: require both tenant identity and a matching group.",
    "write-1:KES-INCIDENT-002": "Update 1 at 02:44 UTC: the handoff is in progress; about 140 requests affected. Next: record owners.",
    "write-2:KES-INCIDENT-002": "Update 2 at 02:44 UTC: the handoff is in progress; about 140 requests affected. Next: record owners.",
    "write-3:KES-INCIDENT-002": "Update 3 at 02:44 UTC: the handoff is in progress; about 140 requests affected. Next: record owners.",
}


# region chain
SEVERITIES = ["SEV1", "SEV2", "SEV3"]
TENANTS = ["kestrel-platform", "kestrel-commerce"]


def gate(extracted: dict[str, str], source: str) -> list[str]:
    """The gate: code checks step 1's output before step 2 may use it."""
    problems: list[str] = []
    if extracted["severity"] not in SEVERITIES:
        problems.append(f'severity "{extracted["severity"]}" is not one of {", ".join(SEVERITIES)}')
    if extracted["tenant"] not in TENANTS:
        problems.append(f'unknown tenant "{extracted["tenant"]}"')
    if extracted["symptom"] not in source:
        problems.append(f'symptom "{extracted["symptom"]}" is not quoted from the source')
    return problems


async def incident_chain(model: KeyedModel, incident_id: str) -> str:
    row = INCIDENTS[incident_id]
    source = f"{incident_id}: {row['summary']}"
    extracted = json.loads(
        await model.ask("extract", incident_id, f"Extract severity, tenant and symptom from:\n{source}")
    )
    problems = gate(extracted, row["summary"])
    if problems:
        return f"{incident_id}: stopped at the gate: {'; '.join(problems)}"
    plan = await model.ask(
        "plan", incident_id, f"Plan the mitigation for {incident_id} ({extracted['severity']}): {extracted['symptom']}"
    )
    return f"{incident_id}: {extracted['severity']} {extracted['tenant']} -> {plan}"
# endregion chain


# region route
async def route_issue(model: KeyedModel, issue_id: str, threshold: float) -> dict[str, Any]:
    issue = ISSUES[issue_id]
    reply = json.loads(
        await model.ask(
            "route", issue_id, f"Route {issue_id} to support, security, finance, product or engineering:\n{issue['body']}"
        )
    )
    auto = reply["confidence"] >= threshold
    return {
        "id": issue_id,
        "route": reply["route"] if auto else "human-triage",
        "predicted": reply["route"],
        "confidence": reply["confidence"],
        "label": issue["route"],
        "auto": auto,
    }
# endregion route


# region parallel
async def sectioned(model: KeyedModel, incident_id: str) -> str:
    """Sectioning: independent questions about one incident, asked at the same time."""
    text = f"{incident_id}: {INCIDENTS[incident_id]['summary']}"
    impact, cause, next_step = await asyncio.gather(
        *(model.ask(step, incident_id, f"{step} for {text}") for step in ("impact", "cause", "next"))
    )
    return f"Impact: {impact} Cause: {cause} Next: {next_step}"


async def vote(model: KeyedModel, incident_id: str, samples: int, agreement: float) -> dict[str, Any]:
    """Voting: the same question several times; act only on a clear majority."""
    summary = INCIDENTS[incident_id]["summary"]
    answers = await asyncio.gather(
        *(
            model.ask(f"vote-{i + 1}", incident_id, f"Is {incident_id} customer-facing? Answer yes or no.\n{summary}")
            for i in range(samples)
        )
    )
    winner, n = Counter(answers).most_common(1)[0]
    share = n / samples
    return {"answers": answers, "winner": winner, "share": share, "decided": share >= agreement}
# endregion parallel


# region orchestrate
def worker_incident(incident_id: str) -> str:
    r = INCIDENTS[incident_id]
    return f"{r['id']} {r['severity']}, {r['duration_minutes']} min, issue {r['issue_id']}"


def worker_issue(issue_id: str) -> str:
    r = ISSUES[issue_id]
    return f"{r['id']} routed to {r['route']}, status {r['status']}"


def worker_owner(_issue_id: str) -> str:
    raise ConnectionError("the owner directory is unavailable")  # EXAMPLE: a dependency that is down


WORKERS: dict[str, Callable[[str], str]] = {
    "incident": worker_incident,
    "issue": worker_issue,
    "owner": worker_owner,
}


def is_step(step: str) -> bool:
    """The step check: "draft", or a worker that exists and one id for it."""
    name, _, arg = step.partition(" ")
    return step == "draft" or (name in WORKERS and arg != "" and " " not in arg)


async def orchestrate(model: KeyedModel, goal: str, log: Callable[[str], None], max_plans: int = 2) -> str:
    """Planner-executor: run the plan step by step; on a failed step, ask for a new plan."""
    plan: list[str] = json.loads(await model.ask("planner", goal, f"Plan the steps to hand off {goal}"))
    facts: list[str] = []
    for attempt in range(1, max_plans + 1):
        log(f"plan {attempt}: {' | '.join(plan)}")
        failed: str | None = None
        bad = next((step for step in plan if not is_step(step)), None)
        if bad is not None:
            failed = f'"{bad}" does not name a worker and one id'
            log(f"  refused {failed}")
        for step in plan if failed is None else []:
            if step == "draft":
                return await model.ask("draft", goal, f"Draft the handoff for {goal} from:\n" + "\n".join(facts))
            name, arg = step.split(" ")
            try:
                facts.append(WORKERS[name](arg))
                log(f"  ok   {step} -> {facts[-1]}")
            except Exception as err:  # noqa: BLE001 - a failed step goes to the replanner
                failed = f"{step} failed: {err}"
                log(f"  fail {failed}")
                break
        if failed is None or attempt == max_plans:
            break
        plan = json.loads(
            await model.ask("replanner", goal, f"For {goal}, {failed}. Known: {'; '.join(facts)}. New plan?")
        )
    return "stopped: no plan reached the draft step"
# endregion orchestrate


# region evaluate
def rubric(draft: str, affected: str) -> list[str]:
    """A rubric you can check in code: a UTC time, the affected-request count, a next step."""
    missing: list[str] = []
    if not re.search(r"\d\d:\d\d UTC", draft):
        missing.append("a time in UTC")
    if affected not in draft:
        missing.append(f"the {affected} affected requests")
    if "Next:" not in draft:
        missing.append("a next step")
    return missing


async def refine(
    model: KeyedModel, incident_id: str, max_iterations: int, log: Callable[[str], None]
) -> dict[str, Any]:
    affected = INCIDENTS[incident_id]["affected_requests"]
    best_draft, best_missing = "", float("inf")
    feedback = "none yet"
    for i in range(1, max_iterations + 1):
        draft = await model.ask(f"write-{i}", incident_id, f"Write a customer update for {incident_id}. Feedback: {feedback}")
        missing = rubric(draft, affected)
        log(f"  iteration {i}: missing {', '.join(missing) if missing else 'nothing'}")
        if len(missing) < best_missing:
            best_draft, best_missing = draft, len(missing)
        if not missing:
            return {"stop": "passed", "iterations": i, "draft": draft}
        feedback = f"add {', '.join(missing)}"
    return {"stop": "iteration cap", "iterations": max_iterations, "draft": best_draft}
# endregion evaluate


async def main() -> list[str]:
    out: list[str] = []
    log = out.append
    model = KeyedModel(REPLIES)

    log("== 1. prompt chain with a gate")
    for incident_id in ("KES-INCIDENT-008", "KES-INCIDENT-004"):
        log(await incident_chain(model, incident_id))
    log(f"model calls: {model.calls}")

    log("")
    threshold = 0.8  # lower it to 0.5 and run again (see Try it)
    log(f"== 2. routing with a confidence threshold of {threshold}")
    agree = auto_count = 0
    for issue_id in ("KES-ISSUE-005", "KES-ISSUE-004", "KES-ISSUE-009", "KES-ISSUE-006"):
        r = await route_issue(model, issue_id, threshold)
        log(f"{issue_id} -> {r['route']:<12} (predicted {r['predicted']} at {r['confidence']}; label {r['label']})")
        if r["auto"]:
            auto_count += 1
            agree += 1 if r["predicted"] == r["label"] else 0
    log(f"routed automatically: {auto_count} of 4, all correct: {'true' if agree == auto_count else 'false'}")

    log("")
    log("== 3. parallel: sectioning and voting")
    before = model.calls
    log(await sectioned(model, "KES-INCIDENT-008"))
    for incident_id in ("KES-INCIDENT-009", "KES-INCIDENT-003"):
        v = await vote(model, incident_id, 5, 0.8)
        action = "act" if v["decided"] else "ask a person"
        log(f"{incident_id}: votes {','.join(v['answers'])} -> {v['winner']} at {v['share']}; {action}")
    log(f"model calls for section 3: {model.calls - before}")

    log("")
    log("== 4. orchestrator and workers, with a replan")
    log(f"result: {await orchestrate(model, 'KES-INCIDENT-004', log)}")

    log("")
    log("== 5. evaluator-optimizer with an iteration cap of 3")
    for incident_id in ("KES-INCIDENT-010", "KES-INCIDENT-002"):
        log(f"{incident_id}:")
        r = await refine(model, incident_id, 3, log)
        log(f"  stop: {r['stop']} after {r['iterations']}; kept: {r['draft']}")
    log(f"model calls in total: {model.calls}")
    return out


if __name__ == "__main__":
    for line in asyncio.run(main()):
        print(line)
