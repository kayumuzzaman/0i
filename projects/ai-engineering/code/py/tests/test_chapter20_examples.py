# pyright: reportMissingTypeStubs=false, reportUnknownVariableType=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownParameterType=false, reportUnknownLambdaType=false, reportAttributeAccessIssue=false, reportTypedDictNotRequiredAccess=false, reportIndexIssue=false, reportArgumentType=false, reportReturnType=false
"""Tests for Chapter 20 examples (Multi-Agent Systems & Frameworks)."""

import subprocess
import sys
from pathlib import Path


def test_chapter20_example_output_matches_recorded_txt() -> None:
    py_script = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "20"
        / "multi_agent.py"
    )
    expected_txt = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "20"
        / "multi_agent.txt"
    )

    result = subprocess.run(
        [sys.executable, str(py_script)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == expected_txt.read_text(encoding="utf-8")


def test_recorded_worker_output_drives_the_supervisor() -> None:
    import importlib.util

    path = (
        Path(__file__).resolve().parent.parent
        / "examples"
        / "20"
        / "multi_agent.py"
    )
    spec = importlib.util.spec_from_file_location("ch20_multi_agent", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)

    class ChangedProvider:
        responses = None

        def __init__(self) -> None:
            self.responses = self

        def create(self, params: dict[str, object]) -> dict[str, object]:
            role = params["input"][0]["content"]
            return {
                "output": [
                    {
                        "type": "message",
                        "role": "assistant",
                        "content": f"CHANGED RECORDING for {role}",
                    }
                ]
            }

    supervisor = module.MultiAgentSupervisor(ChangedProvider())
    logs = supervisor.execute_task("A different task")
    assert any("CHANGED RECORDING for research" in line for line in logs)
    assert not any("O(1) get/put" in line for line in logs)
    assert supervisor.get_context("code") == "CHANGED RECORDING for code"


def test_coordination_example_matches_recording_and_typescript() -> None:
    root = Path(__file__).resolve().parent.parent
    result = subprocess.run(
        [sys.executable, str(root / "examples" / "20" / "coordination.py")],
        capture_output=True,
        text=True,
        check=True,
        timeout=20,
    )
    expected = (root / "examples" / "20" / "coordination.txt").read_text(encoding="utf-8")
    assert result.stdout == expected
    assert not result.stderr
    assert expected == (
        root.parent / "ts" / "examples" / "20" / "coordination.txt"
    ).read_text(encoding="utf-8")
    # The supervisor reads more in total but less in its largest context.
    assert "supervisor + workers   calls=10  words read=  820  largest context= 174" in expected
