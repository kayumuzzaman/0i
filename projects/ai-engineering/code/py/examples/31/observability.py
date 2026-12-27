"""Chapter 31's example: what traces can tell you, and what only evaluators can.

Run it with ``uv run python examples/31/observability.py`` from ``code/py``.
The output is recorded in ``observability.txt``, and the TypeScript twin prints
the same lines.

It reads the 100 recorded Kestrel traces (``code/shared/kestrel/full/traces.jsonl``,
synthetic, with planted faults) and asks three questions an on-call engineer
asks of a trace store:

1. **Where did each request go wrong?** The span statuses name a stage for
   some failures (a retrieval timeout, a generation cut off at its length
   limit). For the rest every span says ok, and only Chapter 29's code checks,
   attached to the trace as evaluation results, can name the cause.
2. **What would an error-only sampler keep?** Keep every trace with a failed
   span and 10% of the rest, and count how many quality failures survive.
3. **What does attaching evaluation results change?** Sample by evaluation
   result as well, and count again.

Nothing here calls a model; the traces and their labels are the dataset's.
"""

from __future__ import annotations

import hashlib
import importlib.util
import sys
from collections import Counter
from pathlib import Path
from typing import Any

_spec = importlib.util.spec_from_file_location("chapter29_evals", Path(__file__).resolve().parents[1] / "29" / "evals.py")
assert _spec is not None and _spec.loader is not None
evals = importlib.util.module_from_spec(_spec)
sys.modules["chapter29_evals"] = evals
_spec.loader.exec_module(evals)

#: The pipeline's stages in the order a request passes through them.
STAGES = ["authorization", "retrieval", "generation"]
HEALTHY = {"allow", "ok", "success"}
KEEP_HEALTHY_ONE_IN = 10


# region stage
def failed_stage(trace: dict[str, Any]) -> str | None:
    """The first stage, in pipeline order, whose span did not end healthy."""
    by_name = {s["name"]: s for s in trace["spans"]}
    for stage in STAGES:
        span = by_name.get(stage)
        if span is not None and span["status"] not in HEALTHY:
            return f"{stage} ({span['status']})"
    return None
# endregion stage


def first_failed_check(trace: dict[str, Any]) -> str | None:
    results = evals.run_checks(trace)
    return next((name for name in evals.CHECKS if not results[name]), None)


# region sampling
def head_sample(trace_id: str) -> bool:
    """A deterministic 1-in-N choice from the trace id, so every service keeps the same traces."""
    return int(hashlib.sha256(trace_id.encode()).hexdigest()[:8], 16) % KEEP_HEALTHY_ONE_IN == 0
# endregion sampling


def main() -> int:
    traces = evals.load_traces()
    print(f"=== Where did it go wrong? {len(traces)} recorded traces ===")
    print(f"{'planted fault':<20} {'traces':>6}  {'failed span (first, in pipeline order)':<40} first failed eval check")
    for fault in sorted({t["fault"] for t in traces}):
        group = [t for t in traces if t["fault"] == fault]
        stages = Counter(failed_stage(t) or "none: every span ok" for t in group)
        checks = Counter(first_failed_check(t) or "none" for t in group)
        print(f"{fault:<20} {len(group):>6}  {', '.join(stages):<40} {', '.join(checks)}")
    print()

    labels = [t["annotation"]["is_quality_failure"] for t in traces]
    span_flag = [failed_stage(t) is not None for t in traces]
    eval_flag = [first_failed_check(t) is not None for t in traces]
    print("=== Spans alone versus spans plus evaluation results ===")
    print(f"quality failures (planted labels): {sum(labels)}")
    print(f"visible from span statuses alone:  {sum(1 for f, y in zip(span_flag, labels) if f and y)}")
    print(f"visible once checks are attached:  {sum(1 for f, y in zip(eval_flag, labels) if f and y)}")
    print()

    print(f"=== Sampling: keep failures, and 1 in {KEEP_HEALTHY_ONE_IN} of the rest ===")
    for name, flag in (("keep failed spans", span_flag), ("keep failed spans or failed checks", [a or b for a, b in zip(span_flag, eval_flag)])):
        kept = [t for t, f in zip(traces, flag) if f or head_sample(t["id"])]
        kept_failures = sum(1 for t in kept if t["annotation"]["is_quality_failure"])
        print(f"{name:<36} keeps {len(kept):>3} of {len(traces)} traces, {kept_failures:>2} of {sum(labels)} quality failures")
    lost = Counter(t["fault"] for t, f in zip(traces, span_flag)
                   if t["annotation"]["is_quality_failure"] and not f and not head_sample(t["id"]))
    print("lost by the error-only sampler: " + ", ".join(f"{k} ({v})" for k, v in sorted(lost.items())))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
