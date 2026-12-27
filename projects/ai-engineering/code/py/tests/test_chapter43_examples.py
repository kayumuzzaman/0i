"""Tests for the Chapter 43 example (operating Lore)."""

import runpy
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = (
    Path(__file__).resolve().parent.parent / "examples" / "43" / "lore_operations.py"
)
NS = runpy.run_path(str(SCRIPT))


def test_output_matches_recording_and_typescript_track() -> None:
    result = subprocess.run(
        [sys.executable, str(SCRIPT)], capture_output=True, text=True, check=True
    )
    expected = SCRIPT.with_name("lore_operations.txt").read_text(encoding="utf-8")
    assert result.stdout == expected
    ts = SCRIPT.parents[3] / "ts" / "examples" / "43" / "lore_operations.txt"
    assert expected == ts.read_text(encoding="utf-8")


def test_refunds_a_failed_call_and_never_calls_the_provider_over_quota() -> None:
    quota = NS["Quota"](1000)
    calls: list[int] = []

    def down() -> int:
        calls.append(1)
        raise RuntimeError("down")

    assert "refunded" in NS["guarded_call"](quota, 600, down)
    assert quota.used == 0
    assert "429" in NS["guarded_call"](quota, 1200, lambda: calls.append(1) or 1)
    assert len(calls) == 1


def test_judges_a_provider_by_its_stored_facts() -> None:
    providers = {"local-ish": NS["ProviderFacts"](local=False, retains_data=False)}
    policy = NS["TenantPolicy"](("local-ish",), True, False)
    assert NS["route_allowed"](policy, "local-ish", providers) == "refused: not local"
    assert "not on the tenant's list" in NS["route_allowed"](
        policy, "unknown", providers
    )


def test_keeps_a_user_in_one_bucket_and_trips_after_consecutive_errors_only() -> None:
    bucket = NS["bucket_of"]
    assert bucket("t", "u") == bucket("t", "u")
    assert bucket("t", "u") != bucket("other", "u")
    canary = NS["Canary"](100, 2)
    for ok in [False, True, False]:
        canary.record(ok)
    assert not canary.tripped
    canary.record(False)
    assert canary.tripped
    assert canary.route(0) == "primary"


def test_holds_a_migration_that_loses_a_critical_case() -> None:
    gate = NS["migration_gate"]([0.5, 0.9], [1.0, 0.8], [1], 0.01)
    assert gate["gain"] > 0
    assert not gate["promote"]
    assert NS["migration_gate"]([0.5, 0.9], [1.0, 0.8], [], 0.01)["promote"]


def test_pages_only_when_both_windows_burn_fast() -> None:
    assert NS["burn_rate"](1, 100, 0.99) == pytest.approx(1)
    assert not NS["should_page"]((300, 1000), (0, 100), 0.99, 14.4)["page"]
    assert NS["should_page"]((300, 1000), (30, 100), 0.99, 14.4)["page"]
