"""EXAMPLE: an overnight triage run that is killed for real, then resumes from disk.

The parent starts a worker as a separate OS process. The worker writes a plan,
then works through it, posting one draft per issue to an approval inbox (the
"downstream" service) and appending each finished step to a journal. All three
live in files in a fresh temporary folder, the way a real worker would use a
volume or a database. The first run kills itself with SIGKILL just after the
third draft is posted and before the journal records it: the crash window.
The second run reads the plan and the journal, skips what is recorded, repeats
the unrecorded step (the inbox drops the repeat because it carries the same
idempotency key) and applies a steering message that arrived between runs.

No model is called: the planner's ordering and the draft texts are fixed rules
over the synthetic Kestrel issues. The kill, the files and the resume are real.

Run it with ``uv run python examples/21/resume.py`` from ``code/py``. The
TypeScript twin prints the same lines; both are recorded in ``resume.txt``.
"""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

# region worker
ISSUES = {
    "KES-ISSUE-004": ("Deleted subject remains in vector search", "P1"),
    "KES-ISSUE-005": ("Usage invoice appears to count retries", "P2"),
    "KES-ISSUE-008": ("Payment timeout enables a second submit", "P1"),
    "KES-ISSUE-009": ("Report refresh masks a stale watermark", "P3"),
}


def read_jsonl(path: Path) -> list[dict[str, str]]:
    """A line counts once its newline is on disk, so a torn last line is skipped."""
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").split("\n")[:-1]]


def cut_torn_line(path: Path) -> None:
    """Cut off a torn last line, so the next entry starts on a line of its own."""
    if path.exists():
        os.truncate(path, path.read_bytes().rfind(b"\n") + 1)


def append_jsonl(path: Path, entry: dict[str, str]) -> None:
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry, sort_keys=True) + "\n")
        f.flush()
        os.fsync(f.fileno())  # the line is on disk before we go on


def post_draft(inbox: Path, key: str, text: str) -> str:
    """The downstream approval inbox. It honours the idempotency key."""
    if any(entry["key"] == key for entry in read_jsonl(inbox)):
        return "duplicate dropped by the inbox"
    append_jsonl(inbox, {"key": key, "text": text, "status": "pending_approval"})
    return "posted"


def worker(folder: Path, crash_after: str | None) -> None:
    plan_file, journal, inbox, steer = (folder / n for n in ("plan.json", "journal.jsonl", "inbox.jsonl", "steer.jsonl"))
    cut_torn_line(journal)
    if plan_file.exists():
        plan = json.loads(plan_file.read_text(encoding="utf-8"))
        print(f"  plan read from disk: {len(plan)} steps")
    else:  # the planner: severity first, then id. Written once, never recomputed.
        plan = sorted(ISSUES, key=lambda i: (ISSUES[i][1], i))
        draft = plan_file.with_name("plan.json.tmp")
        with draft.open("w", encoding="utf-8") as f:
            f.write(json.dumps(plan))
            f.flush()
            os.fsync(f.fileno())
        draft.replace(plan_file)  # the whole plan or none, never half
        print(f"  plan written: {', '.join(plan)}")
    done = {entry["key"] for entry in read_jsonl(journal) if entry.get("kind") == "step"}
    applied = {entry["steer"] for entry in read_jsonl(journal) if entry.get("kind") == "steer"}
    for issue in plan:
        # Steering is read between steps, never in the middle of one.
        for message in read_jsonl(steer):
            if message["id"] not in applied:
                append_jsonl(journal, {"kind": "steer", "steer": message["id"]})
                applied.add(message["id"])
                print(f"  steering applied before {issue}: {message['text']}")
        skipped = {m["skip"] for m in read_jsonl(steer)}
        key = f"triage-draft-{issue}"
        if key in done:
            print(f"  {issue}: in journal, skipped")
            continue
        if issue in skipped:
            append_jsonl(journal, {"kind": "step", "key": key, "result": "skipped by steering"})
            print(f"  {issue}: skipped by steering, recorded")
            continue
        title, severity = ISSUES[issue]
        outcome = post_draft(inbox, key, f"[{severity}] {title}: proposed owner and next step")
        print(f"  {issue}: draft {outcome}")
        if issue == crash_after:
            sys.stdout.flush()
            os.kill(os.getpid(), signal.SIGKILL)  # dies before the journal line
        append_jsonl(journal, {"kind": "step", "key": key, "result": outcome})
# endregion worker


# region supervisor
def run_worker(folder: Path, crash_after: str | None) -> str:
    args = [sys.executable, __file__, "--worker", str(folder)]
    if crash_after:
        args.append(crash_after)
    proc = subprocess.run(args, capture_output=True, text=True, timeout=30, check=False)
    print(proc.stdout, end="")
    if proc.returncode < 0:
        return f"killed by {signal.Signals(-proc.returncode).name}"
    return f"exited with code {proc.returncode}"


def main() -> None:
    folder = Path(tempfile.mkdtemp(prefix="kestrel-night-"))
    try:
        print("Run 1 (the worker will be killed after posting KES-ISSUE-005)")
        print(" ", run_worker(folder, crash_after="KES-ISSUE-005"))
        journal = read_jsonl(folder / "journal.jsonl")
        inbox = read_jsonl(folder / "inbox.jsonl")
        print(f"  after the crash: {len(journal)} journal lines, {len(inbox)} drafts in the inbox")
        append_jsonl(folder / "steer.jsonl", {"id": "s1", "skip": "KES-ISSUE-009", "text": "skip KES-ISSUE-009, the customer closed it"})
        print()
        print("Run 2 (a fresh process, same folder)")
        print(" ", run_worker(folder, crash_after=None))
        print()
        print("Inbox, one line per draft:")
        for entry in read_jsonl(folder / "inbox.jsonl"):
            print(f"  {entry['key']}  {entry['status']}")
        steps = [e for e in read_jsonl(folder / "journal.jsonl") if e.get("kind") == "step"]
        print(f"Journal: {len(steps)} steps recorded; KES-ISSUE-005's draft was posted once although its step ran twice.")
    finally:
        shutil.rmtree(folder)
# endregion supervisor


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--worker":
        worker(Path(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        main()
