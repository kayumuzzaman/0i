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

/** 1 if any check is "missing" or "error", else 0. */
export function exitCode(checks: Check[]): 0 | 1 {
  return checks.some((c) => c.status === "missing" || c.status === "error")
    ? 1
    : 0;
}

async function postgresCheck(env: Env): Promise<Check> {
  let open = false;
  try {
    open = await env.portOpen("localhost", 5432);
  } catch {
    open = false;
  }
  if (open) {
    return {
      name: "postgres",
      status: "ok",
      detail: "Postgres is accepting connections on localhost:5432",
      nextStep: "",
    };
  }
  return {
    name: "postgres",
    status: "error",
    detail: "Postgres is not reachable on localhost:5432 — run make up",
    nextStep: "make up",
  };
}

export async function runDoctor(env: Env): Promise<Check[]> {
  return [
    await versionCheck(env, "node"),
    await versionCheck(env, "git"),
    await postgresCheck(env),
  ];
}
