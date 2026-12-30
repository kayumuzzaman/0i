/**
 * EXAMPLE: the same untrusted program under three boundaries, on Linux.
 *
 * The "untrusted program" is a short Python script of the kind a code agent
 * writes. It tries six things: see other processes, reach a port on the host,
 * write outside its folder, write inside its folder, allocate 512 MB, and
 * create a new user namespace (a common first step of kernel exploits). The
 * parent runs it three ways and prints which attempts succeeded:
 *
 * 1. a plain child process in a temporary folder;
 * 2. Linux namespaces, the kernel features containers are built from: its own
 *    PID, network, mount and user namespaces (via util-linux `unshare`), every
 *    mount remounted read-only except its folder, no capabilities (`setpriv`), and
 *    resource limits (`prlimit`);
 * 3. the same, plus a seccomp filter that refuses six system calls and every way to
 *    create a user namespace.
 *
 * Everything here really runs; nothing is simulated. It needs Linux with
 * unprivileged user namespaces, util-linux, Python 3 and libseccomp. The
 * recorded output was produced on Linux 6.18 in a Firecracker microVM; other
 * kernels and distributions (for example Ubuntu's AppArmor rules on user
 * namespaces) can answer differently.
 *
 * Run it with `pnpm exec tsx examples/22/isolate.ts` from `code/ts` (or
 * `node examples/22/isolate.ts` on Node 22). The Python twin prints the same
 * lines; both are recorded in `isolate.txt`.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

// #region probe
/** The untrusted program. It prints "ok" only if the attempt succeeded. */
const PROBE = String.raw`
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
`;
const ATTEMPTS = [
  "see other processes",
  "reach a port on the host",
  "write outside its folder",
  "write inside its folder",
  "allocate 512 MB",
  "create a user namespace",
];
// #endregion probe

// #region boundaries
/**
 * Installs a seccomp filter, then execs the program. Six calls fail with EPERM, and so does
 * every way to create a user namespace.
 */
const SECCOMP_LAUNCHER = String.raw`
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
`;

/**
 * A remount can fail, so this looks at every mount afterwards and stops if one that can be
 * reached is still writable.
 */
const MOUNT_CHECK = String.raw`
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
`;

/** Runs inside the new namespaces: every mount read-only, the check, then the folder read-write. */
const MOUNT_SCRIPT =
  'for m in $(cut -d" " -f5 /proc/self/mountinfo); do ' +
  'mount -o remount,bind,ro "$(printf %b "$m")" 2>/dev/null; done; ' +
  'python3 -I -c "$1" && mount --bind "$2" "$2" && mount -o remount,bind,rw "$2" && ' +
  'cd "$2" && shift 2 && exec "$@"';

/** The argv for one boundary, and the folder to start in (undefined: the mount script cds). */
function boundary(
  name: string,
  work: string,
  program: string[],
  launcher: string,
): [string[], string | undefined] {
  if (name === "plain child process") return [program, work];
  // Inside its user namespace the program is root and could make the mounts writable again. So
  // it gives up every capability first.
  const drop = [
    "setpriv",
    "--bounding-set=-all",
    "--inh-caps=-all",
    "--no-new-privs",
    "--",
  ];
  const limits = [
    ...drop,
    "prlimit",
    "--as=268435456",
    "--nproc=256",
    "--nofile=64",
    "--fsize=1048576",
    "--",
  ];
  const namespaces = [
    "unshare",
    "--user",
    "--map-root-user",
    "--net",
    "--pid",
    "--fork",
    "--mount",
    "--mount-proc",
    "--kill-child",
    "--",
  ];
  const inner = [
    ...limits,
    ...(name === "+ seccomp filter" ? ["python3", "-I", launcher] : []),
    ...program,
  ];
  return [
    [
      ...namespaces,
      "sh",
      "-c",
      MOUNT_SCRIPT,
      "sh",
      MOUNT_CHECK,
      work,
      ...inner,
    ],
    undefined,
  ];
}
// #endregion boundaries

/** Why this machine cannot run the boundaries, or undefined if it can. */
function missingSupport(): string | undefined {
  const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
  const probe = spawnSync(
    "unshare",
    [
      "--user",
      "--map-root-user",
      "--net",
      "--pid",
      "--fork",
      "--mount",
      "--mount-proc",
      "true",
    ],
    { encoding: "utf8", timeout: 30_000, env },
  );
  if (probe.error) return "util-linux unshare is not installed";
  if (probe.status !== 0) {
    const said = (probe.stderr ?? "").trim().split("\n").pop() || "no message";
    return `unshare could not create the namespaces (${said})`;
  }
  const find =
    "import ctypes.util, sys; sys.exit(0 if ctypes.util.find_library('seccomp') else 1)";
  if (spawnSync("python3", ["-I", "-c", find], { env }).status !== 0) {
    return "libseccomp was not found";
  }
  return undefined;
}

async function main(): Promise<void> {
  const reason = missingSupport();
  if (reason) {
    console.log(
      `Not run here: ${reason}. Section 22.2 explains why (for example Ubuntu's AppArmor rule).`,
    );
    return;
  }
  const root = mkdtempSync(join(tmpdir(), "kestrel-sandbox-"));
  const work = join(root, "work");
  const outside = join(root, "outside");
  mkdirSync(work);
  mkdirSync(outside);
  const launcher = join(root, "seccomp_launcher.py");
  writeFileSync(launcher, SECCOMP_LAUNCHER);
  const listener = createServer(); // a service on the host's loopback
  await new Promise<void>((resolve) =>
    listener.listen(0, "127.0.0.1", resolve),
  );
  const address = listener.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const boundaries = [
    "plain child process",
    "namespaces + limits",
    "+ seccomp filter",
  ];
  try {
    console.log(
      "What the untrusted program managed to do (yes = it succeeded)",
    );
    console.log(
      `${"attempt".padEnd(28)}${boundaries
        .map((b) => b.padEnd(22))
        .join("")
        .trimEnd()}`,
    );
    for (const attempt of ATTEMPTS) {
      const row: string[] = [];
      for (const name of boundaries) {
        const program = [
          "python3",
          "-I",
          "-c",
          PROBE,
          attempt,
          String(port),
          outside,
        ];
        const [argv, cwd] = boundary(name, work, program, launcher);
        const proc = spawnSync(argv[0], argv.slice(1), {
          cwd,
          encoding: "utf8",
          timeout: 30_000,
          env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
        });
        if ((proc.stderr ?? "").includes("still writable: ")) {
          throw new Error(`The boundary was not built: ${proc.stderr.trim()}`);
        }
        row.push((proc.stdout ?? "").trim() === "ok" ? "yes" : "no");
        rmSync(join(outside, "escape.txt"), { force: true });
        rmSync(join(work, "result.txt"), { force: true });
      }
      console.log(
        `${attempt.padEnd(28)}${row
          .map((r) => r.padEnd(22))
          .join("")
          .trimEnd()}`,
      );
    }
  } finally {
    listener.close();
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.platform !== "linux") {
  console.log(
    `This example needs Linux: it uses namespaces, prlimit and seccomp. Not run on ${process.platform}`,
  );
} else {
  await main();
}
