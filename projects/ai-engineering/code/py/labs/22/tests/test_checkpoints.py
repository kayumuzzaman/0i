"""Tests for Lab 22: Sandboxes and Permissions (Python track)."""

from __future__ import annotations

from typing import cast

import pytest

from bookrun.target import load

mod = load("sandbox")

ANALYSIS_SCRIPT = (
    "import csv, json\n"
    "with open('incidents.csv') as handle:\n"
    "    minutes = [int(row['minutes']) for row in csv.DictReader(handle)]\n"
    "print(json.dumps({'meanTTR': sum(minutes) / len(minutes), 'totalResolved': len(minutes)}))\n"
)


def test_checkpoint_1_allowlist_real_timeout_and_no_shell_chaining():
    sandbox = mod.LocalSandbox()
    try:
        ok = sandbox.execute(["node", "-e", "console.log(42)"])
        assert ok.exit_code == 0
        assert ok.stdout.strip() == "42"
        assert ok.timed_out is False

        denied = sandbox.execute(["bash", "-c", "whoami"])
        assert denied.exit_code == 126
        assert "PermissionDenied" in denied.stderr

        chained = sandbox.execute("echo ok; rm -f keep.txt")
        assert chained.exit_code == 0
        assert "ok; rm -f keep.txt" in chained.stdout
    finally:
        sandbox.close()

    deadline = mod.LocalSandbox(timeout_ms=150)
    try:
        timeout = deadline.execute(["python3", "-c", "while True: pass"])
        assert timeout.exit_code == 124
        assert timeout.timed_out is True

        flood = deadline.execute(["python3", "-c", "print('x' * 1000000)"])
        assert flood.exit_code == 125
        assert "OutputLimit" in flood.stderr
    finally:
        deadline.close()


def test_checkpoint_2_agent_executes_real_code_and_parses_real_metrics():
    sandbox = mod.LocalSandbox()
    try:
        agent = mod.DataAnalysisCodeAgent(sandbox)
        cred = mod.EphemeralCredential(
            token="tok_neon_ro_123",
            role="read_only",
            expires_at=5000,
        )
        res = agent.analyze_incidents(ANALYSIS_SCRIPT, cred, 1000)
        assert res["summary"] == "Analysis complete"
        metrics = cast(dict[str, float], res["result"])
        assert metrics["meanTTR"] == 27.5
        assert metrics["totalResolved"] == 10
    finally:
        sandbox.close()


def test_checkpoint_3_read_only_role_blocks_mutations_and_expiry():
    sandbox = mod.LocalSandbox()
    try:
        agent = mod.DataAnalysisCodeAgent(sandbox)
        cred = mod.EphemeralCredential(
            token="tok_neon_ro_123",
            role="read_only",
            expires_at=2000,
        )

        with pytest.raises(RuntimeError, match="PermissionDenied: Read-only credential cannot execute mutations"):
            agent.analyze_incidents("DROP TABLE incidents CASCADE", cred, 1000)

        for bypass in (
            "import os; os.system(\"psql -c 'delete from incidents'\")",
            "SELECT 1; delete from incidents",
            "db.update('incidents');",
        ):
            with pytest.raises(RuntimeError, match="PermissionDenied: Read-only credential cannot execute mutations"):
                agent.analyze_incidents(bypass, cred, 1000)

        with pytest.raises(RuntimeError, match="CredentialExpired: Token is expired"):
            agent.analyze_incidents(ANALYSIS_SCRIPT, cred, 2500)
    finally:
        sandbox.close()
