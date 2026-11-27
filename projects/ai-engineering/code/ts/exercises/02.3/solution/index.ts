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

export async function runDoctor(env: Env): Promise<Check[]> {
  return [await versionCheck(env, "node"), await versionCheck(env, "git")];
}

export function exitCode(checks: Check[]): 0 | 1 {
  return checks.some((c) => c.status === "missing" || c.status === "error")
    ? 1
    : 0;
}

export function renderText(checks: Check[]): string {
  return `${checks.map((c) => `${c.status} ${c.name}: ${c.detail}`).join("\n")}\n`;
}

const STATUSES: readonly string[] = [
  "ok",
  "missing",
  "optional-missing",
  "error",
];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(path: string, why: string): never {
  throw new Error(`${path}: ${why}`);
}

/** Reject any key not in `allowed`, naming it with its path. */
function onlyKeys(
  object: Record<string, unknown>,
  allowed: string[],
  prefix: string,
): void {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) fail(`${prefix}${key}`, "unexpected key");
  }
}

function validateCheck(value: unknown, index: number): Check {
  const at = `checks[${index}]`;
  if (!isObject(value)) fail(at, "must be an object");
  onlyKeys(value, ["name", "status", "detail", "nextStep"], `${at}.`);
  const { name, status, detail, nextStep } = value;
  if (typeof name !== "string" || name.trim() === "") {
    fail(`${at}.name`, "must be a non-blank string");
  }
  if (typeof status !== "string" || !STATUSES.includes(status)) {
    fail(`${at}.status`, `must be one of ${STATUSES.join(", ")}`);
  }
  if (typeof detail !== "string") fail(`${at}.detail`, "must be a string");
  if (typeof nextStep !== "string") fail(`${at}.nextStep`, "must be a string");
  if (status !== "ok" && nextStep === "") {
    fail(`${at}.nextStep`, "must not be empty unless the status is ok");
  }
  return { name, status: status as Status, detail, nextStep };
}

export function validateReport(value: unknown): Report {
  if (!isObject(value)) fail("report", "must be an object");
  onlyKeys(value, ["schemaVersion", "ok", "checks"], "");
  if (value.schemaVersion !== 1) fail("schemaVersion", "must be 1");
  if (typeof value.ok !== "boolean") fail("ok", "must be a boolean");
  if (!Array.isArray(value.checks)) fail("checks", "must be an array");
  const checks = value.checks.map((c: unknown, i: number) =>
    validateCheck(c, i),
  );
  return { schemaVersion: 1, ok: value.ok, checks };
}

export async function doctorCli(
  argv: string[],
  env: Env,
): Promise<{ code: number; stdout: string }> {
  const checks = await runDoctor(env);
  const code = exitCode(checks);
  if (!argv.includes("--json")) return { code, stdout: renderText(checks) };
  const report = validateReport({ schemaVersion: 1, ok: code === 0, checks });
  return { code, stdout: `${JSON.stringify(report)}\n` };
}
