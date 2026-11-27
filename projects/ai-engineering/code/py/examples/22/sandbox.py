"""Chapter 22 Example: the shared process sandbox (Python track).

This is a real OS-process boundary: a child is spawned in a fresh temporary
working directory with a restricted environment, an allowlisted binary, no
shell, a hard deadline and an output ceiling. On macOS a kernel Seatbelt
profile denies writes outside the workdir and denies network access. It is a
process sandbox, not a container or a VM: a container/cloud backend is the
upgrade for a stronger boundary (see the "Container/cloud upgrade" label on
the chapter page).
"""

from __future__ import annotations

import os
import socket
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.sandbox import SandboxOptions, create_sandbox

BOUNDARY_LABEL = (
    "REAL PROCESS SANDBOX: temp cwd, allowlisted binaries, no shell, "
    "hard timeout, capped output"
)

ANALYSIS = (
    "import json, sys\n"
    "numbers = json.loads(sys.stdin.read())\n"
    "print(json.dumps({'mean': sum(numbers) / len(numbers), 'count': len(numbers)}, separators=(',', ':')))\n"
)
INPUT = "[5,10,15,20,25,30,35,40,45,50]"


def run_sandbox_demo() -> None:
    sandbox = create_sandbox(SandboxOptions(timeout_ms=300, max_output_bytes=64))
    try:
        print(BOUNDARY_LABEL)

        print("\n=== 1. Safe data analysis (real subprocess + stdin) ===")
        sandbox.write_file("analysis.py", ANALYSIS)
        analysis = sandbox.run(["python3", "analysis.py"], INPUT)
        print(f"Exit code: {analysis.exit_code}")
        print(f"Output: {analysis.stdout.strip()}")

        print("\n=== 2. Timeout kills the process ===")
        timeout = sandbox.run(["python3", "-c", "import time; time.sleep(10)"])
        print(f"Timed out: {str(timeout.exit_code == 124).lower()}")
        print(f"Error: {timeout.stderr.strip()}")

        print("\n=== 3. Only allowlisted binaries start ===")
        denied = sandbox.run("rm -rf /var/data")
        print(f"Exit code: {denied.exit_code}")
        print(f"Error: {denied.stderr.strip()}")

        print("\n=== 4. Runaway output is killed ===")
        flood = sandbox.run(["python3", "-c", "while True: print('x' * 1000)"])
        print(f"Exit code: {flood.exit_code}")
        print(f"Error: {flood.stderr.strip()}")

        print("\n=== 5. Writes outside the workdir fail ===")
        with tempfile.TemporaryDirectory(prefix="aieb-outside-") as outside:
            victim = os.path.join(outside, "victim.txt")
            Path(victim).write_text("unchanged", encoding="utf-8")
            code = f"open({victim!r}, 'w').write('pwned')"
            escape = sandbox.run(["python3", "-c", code])
            blocked = escape.exit_code != 0 and Path(victim).read_text(encoding="utf-8") == "unchanged"
            print(f"Write outside workdir blocked: {str(blocked).lower()}")

        print("\n=== 6. Network egress fails ===")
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
            net = sandbox.run(["python3", "-c", code])
            print(f"Network egress blocked: {str('CONNECTED' not in net.stdout).lower()}")
        finally:
            listener.close()
    finally:
        sandbox.close()


if __name__ == "__main__":
    run_sandbox_demo()
