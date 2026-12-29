"""EXAMPLE: the same untrusted program under three boundaries, on Linux.

The "untrusted program" is a short Python script of the kind a code agent
writes. It tries six things: see other processes, reach a port on the host,
write outside its folder, write inside its folder, allocate 512 MB, and create
a new user namespace (a common first step of kernel exploits). The parent runs
it three ways and prints which attempts succeeded:

1. a plain child process in a temporary folder;
2. Linux namespaces, the kernel features containers are built from: its own
   PID, network, mount and user namespaces (via util-linux ``unshare``), every
   mount remounted read-only except its folder, and resource limits (``prlimit``);
3. the same, plus a seccomp filter that makes six system calls fail with EPERM.

Everything here really runs; nothing is simulated. It needs Linux with
unprivileged user namespaces, util-linux and libseccomp. The recorded output
was produced on Linux 6.18 in a Firecracker microVM; other kernels and
distributions (for example Ubuntu's AppArmor rules on user namespaces) can
answer differently, and the example says so rather than guessing.

Run it with ``uv run python examples/22/isolate.py`` from ``code/py``. The
TypeScript twin prints the same lines; both are recorded in ``isolate.txt``.
"""

from __future__ import annotations

import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

# region probe
#: The untrusted program. It prints "ok" only if the attempt succeeded.
PROBE = r"""
import os, socket, sys
attempt, port, outside = sys.argv[1], int(sys.argv[2]), sys.argv[3]
if attempt == "see other processes":
    done = sum(name.isdigit() for name in os.listdir("/proc")) > 3
elif attempt == "reach a port on the host":
    s = socket.create_connection(("127.0.0.1", port), timeout=1); s.close(); done = True
elif attempt == "write outside its folder":
    open(os.path.join(outside, "escape.txt"), "w").write("x"); done = True
elif attempt == "write inside its folder":
    open("result.txt", "w").write("x"); done = True
elif attempt == "allocate 512 MB":
    block = bytearray(512 * 1024 * 1024); done = True
elif attempt == "create a user namespace":
    os.unshare(os.CLONE_NEWUSER); done = True
print("ok" if done else "no")
"""
ATTEMPTS = [
    "see other processes",
    "reach a port on the host",
    "write outside its folder",
    "write inside its folder",
    "allocate 512 MB",
    "create a user namespace",
]
# endregion probe

# region boundaries
#: Installs a seccomp filter, then execs the program. Six calls fail with EPERM.
SECCOMP_LAUNCHER = r"""
import ctypes, ctypes.util, errno, os, sys
lib = ctypes.CDLL(ctypes.util.find_library("seccomp"))
lib.seccomp_init.restype = ctypes.c_void_p
lib.seccomp_init.argtypes = [ctypes.c_uint32]
lib.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
lib.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
lib.seccomp_load.argtypes = [ctypes.c_void_p]
ALLOW, ERRNO = 0x7FFF0000, 0x00050000
ctx = lib.seccomp_init(ALLOW)
for name in ("unshare", "setns", "mount", "ptrace", "bpf", "keyctl"):
    nr = lib.seccomp_syscall_resolve_name(name.encode())
    if lib.seccomp_rule_add(ctx, ERRNO | errno.EPERM, nr, 0) != 0:
        sys.exit("could not add a seccomp rule for " + name)
if lib.seccomp_load(ctx) != 0:
    sys.exit("could not load the seccomp filter")
os.execvp(sys.argv[1], sys.argv[1:])
"""

#: Runs inside the new namespaces: every mount read-only, then the folder read-write.
MOUNT_SCRIPT = (
    'for m in $(cut -d" " -f5 /proc/self/mountinfo); do '
    'mount -o remount,bind,ro "$m" 2>/dev/null; done; '
    'mount --bind "$1" "$1" && mount -o remount,bind,rw "$1" && cd "$1" && shift && exec "$@"'
)


def boundary(name: str, work: Path, program: list[str], launcher: Path) -> tuple[list[str], str | None]:
    """The argv for one boundary, and the folder to start in (None: the mount script cds)."""
    if name == "plain child process":
        return program, str(work)
    limits = ["prlimit", "--as=268435456", "--nproc=256", "--nofile=64", "--fsize=1048576", "--"]
    namespaces = ["unshare", "--user", "--map-root-user", "--net", "--pid", "--fork",
                  "--mount", "--mount-proc", "--kill-child", "--"]
    inner = limits + (["python3", "-I", str(launcher)] if name == "+ seccomp filter" else []) + program
    return namespaces + ["sh", "-c", MOUNT_SCRIPT, "sh", str(work), *inner], None
# endregion boundaries


def missing_support() -> str | None:
    """Why this machine cannot run the boundaries, or None if it can."""
    env = {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin"}
    try:
        probe = subprocess.run(["unshare", "--user", "--map-root-user", "--net", "--pid", "--fork",
                                "--mount", "--mount-proc", "true"],
                               capture_output=True, text=True, timeout=30, check=False, env=env)
    except FileNotFoundError:
        return "util-linux unshare is not installed"
    if probe.returncode != 0:
        said = (probe.stderr.strip().splitlines() or ["no message"])[-1]
        return f"unshare could not create the namespaces ({said})"
    find = "import ctypes.util, sys; sys.exit(0 if ctypes.util.find_library('seccomp') else 1)"
    if subprocess.run(["python3", "-I", "-c", find], check=False, env=env).returncode != 0:
        return "libseccomp was not found"
    return None


def main() -> None:
    reason = missing_support()
    if reason:
        print(f"Not run here: {reason}. Section 22.2 explains why (for example Ubuntu's AppArmor rule).")
        return
    root = Path(tempfile.mkdtemp(prefix="kestrel-sandbox-"))
    work, outside = root / "work", root / "outside"
    work.mkdir()
    outside.mkdir()
    launcher = root / "seccomp_launcher.py"
    launcher.write_text(SECCOMP_LAUNCHER, encoding="utf-8")
    listener = socket.create_server(("127.0.0.1", 0))  # a service on the host's loopback
    port = listener.getsockname()[1]
    boundaries = ["plain child process", "namespaces + limits", "+ seccomp filter"]
    try:
        print("What the untrusted program managed to do (yes = it succeeded)")
        print(f"{'attempt':<28}" + "".join(f"{b:<22}" for b in boundaries).rstrip())
        for attempt in ATTEMPTS:
            row: list[str] = []
            for name in boundaries:
                program = ["python3", "-I", "-c", PROBE, attempt, str(port), str(outside)]
                argv, cwd = boundary(name, work, program, launcher)
                proc = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, timeout=30, check=False,
                                      env={"PATH": "/usr/bin:/bin:/usr/sbin:/sbin"})
                row.append("yes" if proc.stdout.strip() == "ok" else "no")
                for leftover in (outside / "escape.txt", work / "result.txt"):
                    leftover.unlink(missing_ok=True)
            print(f"{attempt:<28}" + "".join(f"{r:<22}" for r in row).rstrip())
    finally:
        listener.close()
        shutil.rmtree(root)


if __name__ == "__main__":
    if not sys.platform.startswith("linux"):
        print("This example needs Linux: it uses namespaces, prlimit and seccomp. Not run on", sys.platform)
    else:
        main()
