"""Tests for Chapter 21 examples (Python track)."""

import json
import subprocess
import sys
from pathlib import Path

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "21"


def test_task_example_matches_recording():
    recorded = (EXAMPLES_DIR / "task.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "task.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout.strip() == recorded


def test_resume_example_kills_a_real_worker_and_matches_both_recordings():
    recorded = (EXAMPLES_DIR / "resume.txt").read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "resume.py")],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert result.stdout == recorded
    assert "killed by SIGKILL" in recorded
    ts = EXAMPLES_DIR.parent.parent.parent / "ts" / "examples" / "21" / "resume.txt"
    assert recorded == ts.read_text(encoding="utf-8")


def test_resume_worker_skips_a_torn_last_line_and_writes_the_plan_in_one_piece(tmp_path: Path) -> None:
    """A crash in the middle of a write leaves half a line. The next run must still work."""
    steps = [json.dumps({"kind": "step", "key": f"triage-draft-KES-ISSUE-{n}", "result": "posted"}) for n in ("004", "008")]
    (tmp_path / "plan.json.tmp").write_text('["KES-ISS', encoding="utf-8")  # half a plan
    (tmp_path / "journal.jsonl").write_text(steps[0] + "\n" + steps[1][:30], encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "resume.py"), "--worker", str(tmp_path)],
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert "KES-ISSUE-004: in journal, skipped" in result.stdout
    assert "KES-ISSUE-008: draft posted" in result.stdout
    journal = (tmp_path / "journal.jsonl").read_text(encoding="utf-8")
    assert [json.loads(line)["key"][-3:] for line in journal.splitlines()] == ["004", "008", "005", "009"]
    assert len(json.loads((tmp_path / "plan.json").read_text(encoding="utf-8"))) == 4
    assert not (tmp_path / "plan.json.tmp").exists()
