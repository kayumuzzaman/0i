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
 *    mount remounted read-only except its folder, and resource limits
 *    (`prlimit`);
 * 3. the same, plus a seccomp filter that makes six system calls fail with EPERM.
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
/** Installs a seccomp filter, then execs the program. Six calls fail with EPERM. */
const SECCOMP_LAUNCHER = String.raw`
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
`;

/** Runs inside the new namespaces: every mount read-only, then the folder read-write. */
const MOUNT_SCRIPT =
  'for m in $(cut -d" " -f5 /proc/self/mountinfo); do ' +
  'mount -o remount,bind,ro "$m" 2>/dev/null; done; ' +
  'mount --bind "$1" "$1" && mount -o remount,bind,rw "$1" && cd "$1" && shift && exec "$@"';

/** The argv for one boundary, and the folder to start in (undefined: the mount script cds). */
function boundary(
  name: string,
  work: string,
  program: string[],
  launcher: string,
): [string[], string | undefined] {
  if (name === "plain child process") return [program, work];
  const limits = [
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
    [...namespaces, "sh", "-c", MOUNT_SCRIPT, "sh", work, ...inner],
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
