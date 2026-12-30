/**
 * Shared process sandbox (TypeScript track).
 *
 * A real OS-process sandbox, not a regex denylist and not an in-process toy:
 *
 * - every command runs as a child process in a fresh temporary working directory;
 * - the child never sees a shell, so `;`, `|`, `&&` and `$(...)` are ordinary
 *   characters in an argument, never executed syntax;
 * - the binary is chosen from an allowlist and spawned by its resolved absolute
 *   path, so a PATH-planted lookalike cannot be executed;
 * - the child receives only a minimal environment (no inherited secrets);
 * - on macOS a kernel Seatbelt profile denies writes outside the workdir and
 *   denies all network access. That is a process boundary, not a container or
 *   a VM: it is not a defence against a kernel exploit.
 * - a wall-clock deadline kills the process group, and output ceilings kill a
 *   child that prints too much, so a runaway loop or flood cannot exhaust the host.
 */

import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  basename,
  delimiter,
  dirname,
  isAbsolute,
  join,
  resolve,
  sep,
} from "node:path";

/** A command as a shell-free argv, or a string tokenised without a shell. */
export type SandboxCommand = string | { argv: string[] };

export interface SandboxOptions {
  /** Bare binary names that may be spawned. Defaults to a small safe set. */
  allowedCommands?: string[];
  /** Wall-clock deadline in milliseconds (default 2000). */
  timeoutMs?: number;
  /** Maximum captured bytes per stream (default 65536). */
  maxOutputBytes?: number;
  /** Extra environment variables; names must match /^[A-Za-z_][A-Za-z0-9_]*$/. */
  env?: Record<string, string>;
  /** Set false to disable the macOS Seatbelt profile (for diagnostics only). */
  seatbelt?: boolean;
  /** Keep the working directory after close() for inspection. */
  keepWorkdir?: boolean;
}

export interface SandboxResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface Sandbox {
  /** Absolute (real) path of the temporary working directory. */
  readonly workdir: string;
  /** "seatbelt" when a kernel profile is active, "process-only" otherwise. */
  readonly enforcement: "seatbelt" | "process-only";
  run(command: SandboxCommand, input?: string): Promise<SandboxResult>;
  writeFile(relativePath: string, content: string): void;
  readFile(relativePath: string): string;
  deleteFile(relativePath: string): void;
  listFiles(): string[];
  fileExists(relativePath: string): boolean;
  close(): void;
}

export const DEFAULT_ALLOWED_COMMANDS = [
  "node",
  "python3",
  "python",
  "echo",
  "cat",
  "printf",
  "true",
  "false",
] as const;

export const DENIED_EXIT_CODE = 126;
export const TIMEOUT_EXIT_CODE = 124;
export const OUTPUT_LIMIT_EXIT_CODE = 125;

function which(name: string): string | undefined {
  if (name.includes("/") || name.includes("\\")) return undefined;
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    try {
      const stat = statSync(candidate);
      if (stat.isFile() && (stat.mode & 0o111) !== 0) {
        return realpathSync(candidate);
      }
    } catch {
      // Not in this PATH entry.
    }
  }
  return undefined;
}

function resolveAllowed(names: readonly string[]): Map<string, string> {
  const resolved = new Map<string, string>();
  for (const name of names) {
    const path = which(name);
    if (path === undefined) continue; // optional defaults may be absent
    // Key by the name the caller uses, not the realpath basename: on macOS
    // /opt/homebrew/bin/python3 resolves to .../python3.15.
    resolved.set(name, path);
  }
  return resolved;
}

/**
 * Split a command into argv without shell semantics. Quotes group tokens;
 * metacharacters such as `;`, `|`, `&` and `$` stay literal characters.
 */
export function tokenize(command: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | undefined;
  let escaped = false;
  let started = false;
  const flush = (): void => {
    if (started) {
      tokens.push(current);
      current = "";
      started = false;
    }
  };

  for (const char of command) {
    if (escaped) {
      current += char;
      started = true;
      escaped = false;
    } else if (char === "\\" && quote !== "'") {
      escaped = true;
      started = true;
    } else if (quote !== undefined) {
      if (char === quote) quote = undefined;
      else current += char;
      started = true;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      flush();
    } else {
      current += char;
      started = true;
    }
  }
  if (escaped) current += "\\";
  flush();
  return tokens;
}

function quoteSbpl(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * Framework builds of Python re-exec a second binary inside their own install
 * root (Python.app/Contents/MacOS/Python). Only that framework root needs a
 * subpath rule; every other binary gets an exact literal rule, so allowing
 * `/bin/echo` never quietly allows every other binary in `/bin`.
 */
function frameworkRoot(path: string): string | undefined {
  const framework = path.indexOf("/Frameworks/");
  return framework >= 0 ? path.slice(0, framework) : undefined;
}

function writeSeatbeltProfile(
  workdir: string,
  executables: Iterable<string>,
): string {
  const profileDir = mkdtempSync(join(tmpdir(), "aieb-profile-"));
  const paths = Array.from(executables);
  const lines = [
    "(version 1)",
    "(deny default)",
    "(allow file-read*)",
    ...paths.map((path) => `(allow process-exec (literal ${quoteSbpl(path)}))`),
    ...Array.from(
      new Set(
        paths
          .map(frameworkRoot)
          .filter((root): root is string => root !== undefined),
      ),
      (root) => `(allow process-exec (subpath ${quoteSbpl(root)}))`,
    ),
    "(allow process-fork)",
    "(allow sysctl-read)",
    "(allow mach-lookup)",
    "(allow iokit-open)",
    "(allow user-preference-read)",
    "(allow pseudo-tty)",
    `(allow file-write* (subpath ${quoteSbpl(workdir)}))`,
    "(deny network*)",
  ];
  const profilePath = join(profileDir, "profile.sb");
  writeFileSync(profilePath, `${lines.join("\n")}\n`, { mode: 0o600 });
  return profilePath;
}

/**
 * Where a path really leads once every link in it is followed, also when its last parts do
 * not exist yet. `realpathSync` alone throws for those, and a link to a missing file is
 * exactly what a write would follow.
 */
function realTarget(path: string, links = 0): string {
  try {
    return realpathSync(path);
  } catch {
    // A part is missing, or a link leads nowhere: resolve the parent, then this name.
  }
  const here = join(realTarget(dirname(path), links), basename(path));
  let target: string;
  try {
    target = readlinkSync(here);
  } catch {
    return here; // not a link: a file or folder that is still to be made
  }
  if (links >= 40) throw new Error(`Too many links: ${path}`);
  return realTarget(resolve(dirname(here), target), links + 1);
}

export function createSandbox(options: SandboxOptions = {}): Sandbox {
  const timeoutMs = options.timeoutMs ?? 2000;
  const maxOutputBytes = options.maxOutputBytes ?? 64 * 1024;
  const keepWorkdir = options.keepWorkdir ?? false;
  const workdir = realpathSync(mkdtempSync(join(tmpdir(), "aieb-sbx-")));
  const allowed = resolveAllowed(
    options.allowedCommands ?? DEFAULT_ALLOWED_COMMANDS,
  );
  const useSeatbelt =
    options.seatbelt !== false && process.platform === "darwin";
  const profile = useSeatbelt
    ? writeSeatbeltProfile(workdir, allowed.values())
    : undefined;

  const runtimeDirs = new Set(
    Array.from(allowed.values(), (path) =>
      path.slice(0, path.lastIndexOf("/")),
    ),
  );
  const childEnv: Record<string, string> = {
    PATH: `${Array.from(runtimeDirs).join(":")}:/usr/bin:/bin`,
    HOME: workdir,
    TMPDIR: workdir,
    LANG: "C.UTF-8",
  };
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`Invalid environment variable name: ${key}`);
    }
    childEnv[key] = value;
  }

  function safePath(relativePath: string): string {
    if (!relativePath || isAbsolute(relativePath)) {
      throw new Error(`Path must be relative to the sandbox: ${relativePath}`);
    }
    // The sandboxed code can make links, so check where the path really leads.
    const full = realTarget(resolve(workdir, relativePath));
    if (full !== workdir && !full.startsWith(`${workdir}${sep}`)) {
      throw new Error(`Path escapes the sandbox: ${relativePath}`);
    }
    return full;
  }

  function walk(dir: string, prefix: string, out: string[]): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel, out);
      else out.push(rel);
    }
  }

  return {
    workdir,
    enforcement: profile ? "seatbelt" : "process-only",

    async run(command: SandboxCommand, input = ""): Promise<SandboxResult> {
      const started = Date.now();
      const argv =
        typeof command === "string" ? tokenize(command) : [...command.argv];
      const binary = basename(argv[0] ?? "");
      const executable = binary ? allowed.get(binary) : undefined;
      if (executable === undefined) {
        return {
          exitCode: DENIED_EXIT_CODE,
          stdout: "",
          stderr: `PermissionDenied: command '${binary}' is not on the allowlist`,
          durationMs: Date.now() - started,
        };
      }

      const spawnArgv = profile
        ? ["/usr/bin/sandbox-exec", "-f", profile, executable, ...argv.slice(1)]
        : [executable, ...argv.slice(1)];
      const child = spawn(spawnArgv[0] as string, spawnArgv.slice(1), {
        cwd: workdir,
        env: childEnv,
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"],
      });

      const output: Record<"stdout" | "stderr", Buffer> = {
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
      };
      let killed = false;
      let limited = false;
      const kill = (): void => {
        if (child.pid === undefined) return;
        try {
          if (process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
        } catch {
          // Already gone.
        }
        child.kill("SIGKILL");
        // `close` waits until nobody holds the pipes, and a process that left the group still
        // may. So give the last output a moment, and return without it after that.
        setTimeout(() => finish(null), 100).unref();
      };
      let finish: (code: number | null) => void = () => {};

      const collect = (stream: "stdout" | "stderr", chunk: Buffer): void => {
        output[stream] = Buffer.concat([output[stream], chunk]);
        if (output[stream].length > maxOutputBytes) {
          output[stream] = output[stream].subarray(0, maxOutputBytes);
          limited = true;
          kill();
        }
      };
      // The ceiling counts bytes, so the text is decoded once, at the end. A character that
      // the ceiling cut in half is left out.
      const textOf = (stream: "stdout" | "stderr"): string =>
        new TextDecoder("utf-8", { ignoreBOM: true }).decode(output[stream], {
          stream: limited,
        });

      child.stdout?.on("data", (chunk: Buffer) => collect("stdout", chunk));
      child.stderr?.on("data", (chunk: Buffer) => collect("stderr", chunk));
      child.stdin?.on("error", () => {
        // The child may close stdin before we finish writing; that is fine.
      });
      child.stdin?.end(input);

      const timer = setTimeout(() => {
        killed = true;
        kill();
      }, timeoutMs);

      return await new Promise<SandboxResult>((resolveRun) => {
        child.on("error", (error: Error) => {
          clearTimeout(timer);
          resolveRun({
            exitCode: DENIED_EXIT_CODE,
            stdout: textOf("stdout"),
            stderr: `${textOf("stderr")}SpawnError: ${error.message}`,
            durationMs: Date.now() - started,
          });
        });
        finish = (code: number | null) => {
          clearTimeout(timer);
          child.stdin?.destroy();
          child.stdout?.destroy();
          child.stderr?.destroy();
          let exitCode = code ?? 1;
          let note = "";
          if (killed) {
            exitCode = TIMEOUT_EXIT_CODE;
            note = `\nExecutionTimedOut: command exceeded ${timeoutMs}ms ceiling`;
          } else if (limited) {
            exitCode = OUTPUT_LIMIT_EXIT_CODE;
            note = `\nOutputLimit: captured output exceeded ${maxOutputBytes} bytes`;
          }
          resolveRun({
            exitCode,
            stdout: textOf("stdout"),
            stderr: textOf("stderr") + note,
            durationMs: Date.now() - started,
          });
        };
        child.on("close", finish);
      });
    },

    writeFile(relativePath: string, content: string): void {
      const full = safePath(relativePath);
      const parent = full.slice(0, full.lastIndexOf("/"));
      mkdirSync(parent, { recursive: true });
      writeFileSync(full, content, "utf-8");
    },

    readFile(relativePath: string): string {
      return readFileSync(safePath(relativePath), "utf-8");
    },

    deleteFile(relativePath: string): void {
      unlinkSync(safePath(relativePath));
    },

    listFiles(): string[] {
      const out: string[] = [];
      walk(workdir, "", out);
      return out.sort();
    },

    fileExists(relativePath: string): boolean {
      return existsSync(safePath(relativePath));
    },

    close(): void {
      if (!keepWorkdir) rmSync(workdir, { recursive: true, force: true });
      if (profile)
        rmSync(resolve(profile, ".."), { recursive: true, force: true });
    },
  };
}
