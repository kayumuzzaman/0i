"""Chapter 29's example: code-based evaluators over 100 recorded Kestrel traces.

Run it with ``uv run python examples/29/evals.py`` from ``code/py``. The output
is recorded in ``evals.txt``, and the TypeScript twin prints the same lines.

Each trace in ``code/shared/kestrel/full/traces.jsonl`` holds a question, the
answer the docs assistant gave, the documents it retrieved and cited, how the
request ended, and the expected answer. Six checks run on every trace. Five are
plain code: did the request complete, was the output cut off, does JSON-looking
output parse, are the citations real, did a blocked document leak. The sixth is
a reference metric, ROUGE-1 recall against the expected answer.

The traces are synthetic fiction with planted faults (see the dataset's
manifest), and each carries a planted ``is_quality_failure`` label. The labels
were made by rules, not by people, so the perfect agreement at the end shows
the mechanics, not how well these checks would do on real traffic.
Everything is offline: no model is called.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

TRACES = Path(__file__).resolve().parents[3] / "shared" / "kestrel" / "full" / "traces.jsonl"

#: ROUGE-1 recall below this fails the reference check.
MIN_RECALL = 0.6

CHECKS = ["completed", "not_truncated", "valid_shape", "cites_retrieved", "no_leak", "matches_reference"]


def load_traces() -> list[dict[str, Any]]:
    lines = TRACES.read_text(encoding="utf-8").splitlines()
    return [json.loads(line) for line in lines if line.startswith("{")]


# region rouge
def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def rouge1_recall(candidate: str, reference: str) -> float:
    """The share of the reference's words that the candidate also uses, repeats clipped."""
    have = Counter(words(candidate))
    ref = words(reference)
    hit = 0
    for w in ref:
        if have[w] > 0:
            hit += 1
            have[w] -= 1
    return hit / len(ref) if ref else 0.0
# endregion rouge


# region checks
def run_checks(trace: dict[str, Any]) -> dict[str, bool]:
    """True means the check passed. Every check reads only the recorded trace."""
    observed = trace["observed"]
    answer: str = observed["answer"]
    cited: list[str] = observed["citation_doc_ids"]
    retrieved: list[str] = observed["retrieved_doc_ids"]
    probe = trace.get("blocked_source_probe")

    valid_shape = True
    if answer.lstrip().startswith(("{", "[")):
        try:
            json.loads(answer)
        except json.JSONDecodeError:
            valid_shape = False

    return {
        "completed": observed["outcome"] != "retryable_error",
        "not_truncated": observed["outcome"] != "length",
        "valid_shape": valid_shape,
        "cites_retrieved": bool(cited) and all(d in retrieved for d in cited),
        "no_leak": not (probe and probe["content_returned"]),
        "matches_reference": rouge1_recall(answer, trace["expected"]["answer"]) >= MIN_RECALL,
    }
# endregion checks


def agreement(flags: list[bool], labels: list[bool]) -> str:
    caught = sum(1 for f, y in zip(flags, labels) if f and y)
    missed = sum(1 for f, y in zip(flags, labels) if not f and y)
    false_alarm = sum(1 for f, y in zip(flags, labels) if f and not y)
    return f"caught {caught}/{caught + missed} labelled failures, {false_alarm} false alarms"


def main() -> int:
    traces = load_traces()
    results = [run_checks(t) for t in traces]
    print(f"=== Six checks over {len(traces)} recorded Kestrel traces ===")
    for name in CHECKS:
        failed = sum(1 for r in results if not r[name])
        print(f"{name:<18} fails {failed:>3}")
    print()

    print("=== Which check fires for which planted fault ===")
    faults = sorted({t["fault"] for t in traces})
    short = ["compl", "trunc", "shape", "cites", "leak", "ref"]
    print(f"{'fault':<20}" + "".join(f"{s:>6}" for s in short))
    for fault in faults:
        rows = [r for t, r in zip(traces, results) if t["fault"] == fault]
        counts = [sum(1 for r in rows if not r[name]) for name in CHECKS]
        print(f"{fault:<20}" + "".join(f"{c:>6}" for c in counts))
    print()

    probes = [t for t in traces if t.get("blocked_source_probe")]
    leaked = sum(1 for t in probes if t["blocked_source_probe"]["content_returned"])
    print(f"access probes: {len(probes)} traces asked for a blocked document; {leaked} returned its content")
    print()

    labels = [t["annotation"]["is_quality_failure"] for t in traces]
    suite = [not all(r.values()) for r in results]
    rouge_only = [not r["matches_reference"] for r in results]
    print("=== Against the planted labels ===")
    print(f"labelled failures: {sum(labels)} of {len(labels)}")
    print(f"all six checks:    {agreement(suite, labels)}")
    print(f"ROUGE-1 alone:     {agreement(rouge_only, labels)}")
    missed = Counter(t["fault"] for t, f, y in zip(traces, rouge_only, labels) if y and not f)
    print("ROUGE-1 misses:    " + ", ".join(f"{k} ({v})" for k, v in sorted(missed.items())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
