export type Status = "ok" | "missing" | "optional-missing" | "error";
export type Check = {
  name: string;
  status: Status;
  detail: string;
  nextStep: string;
};
export type Report = { schemaVersion: 1; ok: boolean; checks: Check[] };
export type Env = {
  run(
    cmd: string,
    args: string[],
  ): Promise<{ code: number; stdout: string } | null>;
};

async function versionCheck(env: Env, name: string): Promise<Check> {
  const result = await env.run(name, ["--version"]);
  if (result === null || result.code !== 0) {
    return {
      name,
      status: "missing",
      detail: `${name} was not found`,
      nextStep: `Install ${name}.`,
    };
  }
  return {
    name,
    status: "ok",
    detail: result.stdout.trim().split("\n")[0] ?? "",
    nextStep: "",
  };
}

/** Already done: node and git. */
export async function runDoctor(env: Env): Promise<Check[]> {
  return [await versionCheck(env, "node"), await versionCheck(env, "git")];
}

/** Already done: 1 if any check is "missing" or "error", else 0. */
export function exitCode(checks: Check[]): 0 | 1 {
  return checks.some((c) => c.status === "missing" || c.status === "error")
    ? 1
    : 0;
}

/** Already done: the text report, one line per check. */
export function renderText(checks: Check[]): string {
  return `${checks.map((c) => `${c.status} ${c.name}: ${c.detail}`).join("\n")}\n`;
}

/**
 * YOUR TASK, part 1: check that `value` really is a report, and return it.
 *
 * A valid report is an object with exactly the keys `schemaVersion` (the number 1),
 * `ok` (a boolean) and `checks` (an array). Each check is an object with exactly the
 * keys `name` (a non-blank string), `status` (one of "ok", "missing",
 * "optional-missing", "error"), `detail` (a string) and `nextStep` (a string, which
 * may be empty only when the status is "ok").
 *
 * Contract (the tests check exactly this): otherwise throw an Error whose message
 * contains the path of the first problem: `report` when the value is not an object,
 * `schemaVersion`, `ok` or `checks` for a bad top-level field, `checks[1].status`
 * (the index is the check's position) for a bad field inside a check, and the key
 * itself (`extra`, `checks[0].extra`) for an unexpected key.
 */
export function validateReport(_value: unknown): Report {
  throw new Error("TODO: validate the report");
}

/**
 * YOUR TASK, part 2: add a `--json` flag.
 *
 * With `--json` in `argv`, `stdout` is one JSON document, the report
 * `{ schemaVersion: 1, ok, checks }` where `ok` is true exactly when the exit code is 0.
 * Run the report through validateReport before returning it, so a bug can never print
 * invalid JSON. Without `--json`, `stdout` is renderText(checks). The exit code is
 * exitCode(checks) either way. Other tokens in `argv` are ignored.
 */
export async function doctorCli(
  argv: string[],
  env: Env,
): Promise<{ code: number; stdout: string }> {
  void argv;
  const checks = await runDoctor(env);
  return { code: exitCode(checks), stdout: renderText(checks) };
}
