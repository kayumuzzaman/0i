"""EXAMPLE: the same untrusted program under three boundaries, on Linux.

The "untrusted program" is a short Python script of the kind a code agent
writes. It tries six things: see other processes, reach a port on the host,
write outside its folder, write inside its folder, allocate 512 MB, and create
a new user namespace (a common first step of kernel exploits). The parent runs
it three ways and prints which attempts succeeded:

1. a plain child process in a temporary folder;
2. Linux namespaces, the kernel features containers are built from: its own
   PID, network, mount and user namespaces (via util-linux ``unshare``), every
   mount remounted read-only except its folder, no capabilities (``setpriv``), and
   resource limits (``prlimit``);
3. the same, plus a seccomp filter that refuses six system calls and every way to
   create a user namespace.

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
import ctypes, os, socket, sys
attempt, port, outside = sys.argv[1], int(sys.argv[2]), sys.argv[3]
libc, done = ctypes.CDLL(None, use_errno=True), False
if attempt == "see other processes":
    done = sum(name.isdigit() for name in os.listdir("/proc")) > 3
elif attempt == "reach a port on the host":
    s = socket.create_connection(("127.0.0.1", port), timeout=1); s.close(); done = True
elif attempt == "write outside its folder":
    # First make the mounts writable again, in the old way and in the new one.
    MS_REMOUNT_BIND, AT_RECURSIVE, MOUNT_SETATTR = 32 | 4096, 0x8000, 442
    libc.mount(None, b"/", None, MS_REMOUNT_BIND, None)
    clear_read_only = (ctypes.c_uint64 * 4)(0, 1, 0, 0)
    libc.syscall(MOUNT_SETATTR, -1, b"/", AT_RECURSIVE, clear_read_only, 32)
    open(os.path.join(outside, "escape.txt"), "w").write("x"); done = True
elif attempt == "write inside its folder":
    open("result.txt", "w").write("x"); done = True
elif attempt == "allocate 512 MB":
    block = bytearray(512 * 1024 * 1024); done = True
elif attempt == "create a user namespace":
    # Three calls can do it, so a filter has to know all three.
    CLONE3, CLONE = 435, {"x86_64": 56, "aarch64": 220}[os.uname().machine]
    arguments = (ctypes.c_uint64 * 11)(os.CLONE_NEWUSER)
    for call in ((CLONE, os.CLONE_NEWUSER | 17, 0, 0, 0, 0), (CLONE3, arguments, 88)):
        child = libc.syscall(*call)
        if child == 0:
            os._exit(0)
        done = done or child > 0
    try:
        os.unshare(os.CLONE_NEWUSER); done = True
    except OSError:
        pass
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
#: Installs a seccomp filter, then execs the program. Six calls fail with EPERM, and so does
#: every way to create a user namespace.
SECCOMP_LAUNCHER = r"""
import ctypes, ctypes.util, errno, os, sys
lib = ctypes.CDLL(ctypes.util.find_library("seccomp"))
lib.seccomp_init.restype = ctypes.c_void_p
lib.seccomp_init.argtypes = [ctypes.c_uint32]
lib.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
lib.seccomp_rule_add_array.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint, ctypes.c_void_p]
lib.seccomp_load.argtypes = [ctypes.c_void_p]
ALLOW, ERRNO = 0x7FFF0000, 0x00050000
ctx = lib.seccomp_init(ALLOW)
class Compare(ctypes.Structure):  # "argument 0, masked with a, equals b"
    _fields_ = [("arg", ctypes.c_uint), ("op", ctypes.c_int), ("a", ctypes.c_uint64), ("b", ctypes.c_uint64)]
def refuse(name, error=errno.EPERM, *when):
    nr = lib.seccomp_syscall_resolve_name(name.encode())
    if lib.seccomp_rule_add_array(ctx, ERRNO | error, nr, len(when), (Compare * len(when))(*when)) != 0:
        sys.exit("could not add a seccomp rule for " + name)
for name in ("unshare", "setns", "mount", "ptrace", "bpf", "keyctl"):
    refuse(name)
# clone starts every process and thread, so refuse it only when it asks for a user namespace.
MASKED_EQUAL = 7
refuse("clone", errno.EPERM, Compare(0, MASKED_EQUAL, os.CLONE_NEWUSER, os.CLONE_NEWUSER))
# clone3 has its flags behind a pointer, where a filter cannot look. "No such call" makes the
# C library fall back to clone.
refuse("clone3", errno.ENOSYS)
if lib.seccomp_load(ctx) != 0:
    sys.exit("could not load the seccomp filter")
os.execvp(sys.argv[1], sys.argv[1:])
"""

#: A remount can fail, so this looks at every mount afterwards and stops if one that can be
#: reached is still writable.
MOUNT_CHECK = r"""
import os, sys
for line in open("/proc/self/mountinfo", "rb"):
    # The fifth field is the mount point, with a space written as \040.
    point = line.split()[4].decode("unicode_escape").encode("latin-1")
    try:
        read_only = os.statvfs(point).f_flag & os.ST_RDONLY
    except OSError:
        continue  # out of reach from here, so out of the program's reach too
    if not read_only:
        sys.exit("still writable: " + os.fsdecode(point))
"""

#: Runs inside the new namespaces: every mount read-only, the check, then the folder read-write.
MOUNT_SCRIPT = (
    'for m in $(cut -d" " -f5 /proc/self/mountinfo); do '
    'mount -o remount,bind,ro "$(printf %b "$m")" 2>/dev/null; done; '
    'python3 -I -c "$1" && mount --bind "$2" "$2" && mount -o remount,bind,rw "$2" && '
    'cd "$2" && shift 2 && exec "$@"'
)


def boundary(name: str, work: Path, program: list[str], launcher: Path) -> tuple[list[str], str | None]:
    """The argv for one boundary, and the folder to start in (None: the mount script cds)."""
    if name == "plain child process":
        return program, str(work)
    # Inside its user namespace the program is root and could make the mounts writable again. So
    # it gives up every capability first.
    drop = ["setpriv", "--bounding-set=-all", "--inh-caps=-all", "--no-new-privs", "--"]
    limits = [*drop, "prlimit", "--as=268435456", "--nproc=256", "--nofile=64", "--fsize=1048576", "--"]
    namespaces = ["unshare", "--user", "--map-root-user", "--net", "--pid", "--fork",
                  "--mount", "--mount-proc", "--kill-child", "--"]
    inner = limits + (["python3", "-I", str(launcher)] if name == "+ seccomp filter" else []) + program
    return namespaces + ["sh", "-c", MOUNT_SCRIPT, "sh", MOUNT_CHECK, str(work), *inner], None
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
                if "still writable: " in proc.stderr:
                    sys.exit(f"The boundary was not built: {proc.stderr.strip()}")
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
