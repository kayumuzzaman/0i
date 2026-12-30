"""Tests for Chapter 22 examples and the shared process sandbox (Python track)."""

from __future__ import annotations

import importlib.util
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path
from types import ModuleType

import pytest

from shared.sandbox import SandboxOptions, create_sandbox, tokenize

EXAMPLES_DIR = Path(__file__).resolve().parent.parent / "examples" / "22"


def _comparable(text: str) -> str:
    """Steps 5-6 rely on the macOS Seatbelt profile; elsewhere the sandbox is
    process-only (Chapter 22), so only steps 1-4 are compared there."""
    return text if sys.platform == "darwin" else text.split("=== 5.")[0].strip()


def test_sandbox_example_matches_recording():
    recorded = (EXAMPLES_DIR / "sandbox.txt").read_text(encoding="utf-8").strip()
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "sandbox.py")],
        capture_output=True,
        text=True,
        check=True,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    assert _comparable(result.stdout.strip()) == _comparable(recorded)


def test_tokenize_has_no_shell_semantics():
    assert tokenize("python3 -c \"print('hi there')\"") == [
        "python3",
        "-c",
        "print('hi there')",
    ]
    assert tokenize("echo ok; rm -rf /tmp/x") == [
        "echo",
        "ok;",
        "rm",
        "-rf",
        "/tmp/x",
    ]


def test_runs_a_real_child_with_stdin_in_a_fresh_workdir():
    box = create_sandbox()
    try:
        box.write_file(
            "analysis.py",
            "import json, sys\n"
            "nums = json.loads(sys.stdin.read())\n"
            "print(json.dumps({'mean': sum(nums) / len(nums), 'count': len(nums)}, separators=(',', ':')))\n",
        )
        res = box.run(
            ["python3", "analysis.py"], "[5,10,15,20,25,30,35,40,45,50]"
        )
        assert res.exit_code == 0
        assert res.stdout.strip() == '{"mean":27.5,"count":10}'
        assert "analysis.py" in box.list_files()
        assert res.duration_ms >= 0
    finally:
        box.close()


def test_rejects_non_allowlisted_binary():
    box = create_sandbox()
    try:
        res = box.run("rm -rf /tmp/victim")
        assert res.exit_code == 126
        assert "PermissionDenied" in res.stderr
        assert "'rm'" in res.stderr
    finally:
        box.close()


def test_chained_destructive_commands_are_not_interpreted():
    box = create_sandbox()
    try:
        box.write_file("keep.txt", "keep me")
        first = box.run("echo ok; rm -f keep.txt")
        second = box.run("echo ok && rm -f keep.txt")
        third = box.run("echo ok | rm -f keep.txt")
        assert first.exit_code == 0
        assert "ok; rm -f keep.txt" in first.stdout
        assert "ok && rm -f keep.txt" in second.stdout
        assert "ok | rm -f keep.txt" in third.stdout
        assert box.file_exists("keep.txt")
        assert box.read_file("keep.txt") == "keep me"
    finally:
        box.close()


def test_hard_timeout_kills_a_sleeping_process():
    box = create_sandbox(SandboxOptions(timeout_ms=200))
    try:
        res = box.run(["python3", "-c", "import time; time.sleep(10)"])
        assert res.exit_code == 124
        assert "ExecutionTimedOut: command exceeded 200ms ceiling" in res.stderr
        assert res.duration_ms < 1500
    finally:
        box.close()


def test_output_ceiling_kills_a_flood():
    box = create_sandbox(SandboxOptions(max_output_bytes=64))
    try:
        res = box.run(["python3", "-c", "while True: print('x' * 1000)"])
        assert res.exit_code == 125
        assert "OutputLimit: captured output exceeded 64 bytes" in res.stderr
        assert len(res.stdout) <= 64
    finally:
        box.close()


@pytest.mark.skipif(sys.platform != "darwin", reason="Seatbelt is macOS-only")
def test_writes_outside_the_workdir_are_denied_by_the_kernel():
    box = create_sandbox(SandboxOptions(timeout_ms=2000))
    try:
        assert box.enforcement == "seatbelt"
        with tempfile.TemporaryDirectory(prefix="aieb-outside-") as outside:
            victim = os.path.join(outside, "victim.txt")
            Path(victim).write_text("unchanged", encoding="utf-8")
            code = f"open({victim!r}, 'w').write('pwned')"
            res = box.run(["python3", "-c", code])
            assert res.exit_code != 0
            assert Path(victim).read_text(encoding="utf-8") == "unchanged"
    finally:
        box.close()


@pytest.mark.skipif(sys.platform != "darwin", reason="Seatbelt is macOS-only")
def test_network_egress_is_denied_even_to_a_local_listener():
    box = create_sandbox(SandboxOptions(timeout_ms=2000))
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(1)
    port = listener.getsockname()[1]
    try:
        code = (
            "import socket; "
            f"s = socket.create_connection(('127.0.0.1', {port}), 0.5); "
            "print('CONNECTED'); s.close()"
        )
        res = box.run(["python3", "-c", code])
        assert "CONNECTED" not in res.stdout
    finally:
        listener.close()
        box.close()


def test_only_a_minimal_environment_reaches_the_child():
    box = create_sandbox(SandboxOptions(env={"SANDBOX_TAG": "tagged"}))
    try:
        res = box.run(
            [
                "python3",
                "-c",
                "import os; print(os.environ['HOME']); print(os.environ['SANDBOX_TAG'])",
            ]
        )
        assert res.exit_code == 0
        assert res.stdout.splitlines() == [box.workdir, "tagged"]
    finally:
        box.close()


def test_helper_paths_cannot_escape_the_workdir():
    box = create_sandbox()
    try:
        with pytest.raises(ValueError, match="escapes"):
            box.write_file("../escape.txt", "no")
        with pytest.raises(ValueError, match="relative"):
            box.read_file("/etc/passwd")
    finally:
        box.close()


def test_helpers_do_not_follow_a_link_out_of_the_workdir(tmp_path: Path):
    (tmp_path / "secret.txt").write_text("host secret", encoding="utf-8")
    links = {
        "file": tmp_path / "secret.txt",
        "folder": tmp_path,
        "dangling": tmp_path / "new.txt",
    }
    code = "import os, sys; [os.symlink(*a.split('=')) for a in sys.argv[1:]]"
    box = create_sandbox()
    try:
        made = box.run(["python3", "-c", code, *(f"{t}={n}" for n, t in links.items())])
        assert made.exit_code == 0, made.stderr
        for path in ("file", "folder/secret.txt", "dangling"):
            with pytest.raises(ValueError, match="escapes"):
                box.read_file(path)
            with pytest.raises(ValueError, match="escapes"):
                box.write_file(path, "changed")
            with pytest.raises(ValueError, match="escapes"):
                box.delete_file(path)
        assert [p.name for p in tmp_path.iterdir()] == ["secret.txt"]
        assert (tmp_path / "secret.txt").read_text(encoding="utf-8") == "host secret"
    finally:
        box.close()


def test_sandbox_linux_recording_matches_both_tracks():
    recorded = (EXAMPLES_DIR / "sandbox.linux.txt").read_text(encoding="utf-8")
    ts = EXAMPLES_DIR.parents[2] / "ts" / "examples" / "22" / "sandbox.linux.txt"
    assert recorded == ts.read_text(encoding="utf-8")
    if sys.platform.startswith("linux"):
        result = subprocess.run(
            [sys.executable, str(EXAMPLES_DIR / "sandbox.py")],
            capture_output=True,
            text=True,
            check=True,
            cwd=EXAMPLES_DIR.parent.parent,
        )
        assert result.stdout == recorded


@pytest.mark.skipif(
    not sys.platform.startswith("linux") or shutil.which("unshare") is None,
    reason="the namespace example needs Linux and util-linux",
)
def test_isolate_example_matches_recording_and_typescript():
    """Skipped, not failed, where the example reports that it cannot run (section 22.2)."""
    recorded = (EXAMPLES_DIR / "isolate.txt").read_text(encoding="utf-8")
    ts = EXAMPLES_DIR.parents[2] / "ts" / "examples" / "22" / "isolate.txt"
    assert recorded == ts.read_text(encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(EXAMPLES_DIR / "isolate.py")],
        capture_output=True,
        text=True,
        check=True,
        timeout=120,
        cwd=EXAMPLES_DIR.parent.parent,
    )
    if result.stdout.startswith("Not run here"):
        pytest.skip(result.stdout.strip())
    assert result.stdout == recorded


def test_the_time_limit_holds_while_input_is_written_and_when_a_child_leaves_the_group():
    sandbox = create_sandbox(SandboxOptions(timeout_ms=300, allowed_commands=["python3"]))
    try:
        # A program that never reads fills the pipe, so a plain write would wait for it.
        never_reads = sandbox.run(["python3", "-c", "import time; time.sleep(6)"], "x" * 300_000)
        assert never_reads.exit_code == 124
        assert never_reads.duration_ms < 2000
        # A grandchild in its own session survives the kill and keeps the output pipe open.
        leaves = "import subprocess, time; subprocess.Popen(['python3', '-c', 'import time; time.sleep(4)'], start_new_session=True); time.sleep(6)"
        left = sandbox.run(["python3", "-c", leaves])
        assert left.exit_code == 124
        assert left.duration_ms < 2000
    finally:
        sandbox.close()


def test_input_larger_than_the_pipe_arrives_whole():
    box = create_sandbox()
    try:
        count = box.run(["python3", "-c", "import sys; print(len(sys.stdin.read()))"], "é" * 200_000)
        assert count.stdout.strip() == "200000"
    finally:
        box.close()


def _isolate_example() -> ModuleType:
    spec = importlib.util.spec_from_file_location("isolate_example", EXAMPLES_DIR / "isolate.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_isolate_boundary_stops_when_a_mount_stays_writable(tmp_path: Path) -> None:
    isolate = _isolate_example()
    if not sys.platform.startswith("linux") or isolate.missing_support():
        pytest.skip("this machine cannot create the namespaces")
    argv, _ = isolate.boundary("namespaces + limits", tmp_path, ["echo", "the program ran"], tmp_path)
    env = {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin"}
    good = subprocess.run(argv, capture_output=True, text=True, timeout=30, check=False, env=env)
    assert good.stdout == "the program ran\n", good.stderr
    broken = [arg.replace("mount -o remount,bind,ro ", "false ") for arg in argv]
    assert broken != argv
    bad = subprocess.run(broken, capture_output=True, text=True, timeout=30, check=False, env=env)
    assert bad.returncode != 0
    assert "still writable: " in bad.stderr
    assert bad.stdout == ""
    ts = (EXAMPLES_DIR.parents[2] / "ts" / "examples" / "22" / "isolate.ts").read_text(encoding="utf-8")
    assert isolate.MOUNT_CHECK in ts, "both tracks run the same check"


def test_the_output_limit_counts_bytes_not_characters():
    sandbox = create_sandbox(SandboxOptions(max_output_bytes=64, allowed_commands=["python3"]))
    try:
        # 40 characters of three bytes each are 120 bytes.
        flood = sandbox.run(["python3", "-c", "print('\u20ac' * 40)"])
        assert flood.exit_code == 125
        assert flood.stdout == "\u20ac" * 21  # 63 bytes: no half character at the cut
        small = sandbox.run(["python3", "-c", "print('\u20ac' * 21, end='')"])
        assert (small.exit_code, small.stdout) == (0, "\u20ac" * 21)
    finally:
        sandbox.close()
