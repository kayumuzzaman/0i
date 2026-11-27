export type Check = {
  name: string;
  status: "ok" | "missing" | "optional-missing" | "error";
  detail: string;
  nextStep: string;
};
export type Env = {
  run(
    cmd: string,
    args: string[],
  ): Promise<{ code: number; stdout: string } | null>;
  portOpen(host: string, port: number): Promise<boolean>;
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

/** 1 if any check is "missing" or "error", else 0. Already done: do not change it. */
export function exitCode(checks: Check[]): 0 | 1 {
  return checks.some((c) => c.status === "missing" || c.status === "error")
    ? 1
    : 0;
}

/**
 * The doctor so far checks node and git. YOUR TASK: add a check named `postgres`
 * that asks `env.portOpen("localhost", 5432)`.
 *
 * Contract (the tests check exactly this):
 * - port open: status "ok", empty nextStep, any non-empty detail.
 * - port closed, or `env.portOpen` throws: status "error", nextStep "make up", and a
 *   detail that is exactly the text
 *   `Postgres is not reachable on localhost:5432 — run make up`
 *   (an em dash, not a hyphen).
 * - the node and git checks keep working, and the result still has exactly one
 *   check per name. Because exitCode() fails on "error", a closed port exits 1.
 */
export async function runDoctor(env: Env): Promise<Check[]> {
  return [await versionCheck(env, "node"), await versionCheck(env, "git")];
}
