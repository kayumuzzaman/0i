import {
  type Check,
  type Env,
  REQUIRED,
  type RunResult,
  type Status,
} from "../env.ts";

const ONE_KEY = "Optional. One key (Anthropic or OpenAI) is enough.";

// #region probe
/** Run a command, turning "not installed" and "the probe itself blew up" into plain answers. */
async function probe(
  env: Env,
  cmd: string,
  args: string[],
): Promise<RunResult | null> {
  try {
    return await env.run(cmd, args);
  } catch {
    return null;
  }
}

function check(
  name: string,
  status: Status,
  detail: string,
  nextStep = "",
): Check {
  return { name, status, detail, nextStep };
}

/** A missing required tool is "missing"; a missing optional one never goes past "optional-missing". */
function absent(name: string, detail: string, nextStep: string): Check {
  const required = (REQUIRED as readonly string[]).includes(name);
  return check(
    name,
    required ? "missing" : "optional-missing",
    detail,
    nextStep,
  );
}
// #endregion probe

function firstLine(result: RunResult): string {
  return result.stdout.trim().split("\n")[0] ?? "";
}

// #region node
async function checkNode(env: Env): Promise<Check> {
  const result = await probe(env, "node", ["--version"]);
  if (result === null) {
    return absent(
      "node",
      "node was not found",
      "Install Node 26 (nvm install 26, or nodejs.org).",
    );
  }
  const text = firstLine(result);
  const major = Number(/^v?(\d+)\./.exec(text)?.[1]);
  if (!Number.isInteger(major)) {
    return check(
      "node",
      "error",
      `could not read a version from "${text}"`,
      "Run node --version yourself and check it prints v26 or later.",
    );
  }
  if (major < 26) {
    return check(
      "node",
      "error",
      `${text} is too old; this book needs Node 26 or later`,
      "Install Node 26 (nvm install 26) and open a new terminal.",
    );
  }
  return check("node", "ok", text);
}
// #endregion node

async function checkVersioned(
  env: Env,
  name: string,
  cmd: string,
  install: string,
): Promise<Check> {
  const result = await probe(env, cmd, ["--version"]);
  if (result === null || result.code !== 0) {
    return absent(name, `${cmd} was not found`, install);
  }
  return check(name, "ok", firstLine(result));
}

const PYTHON_INSTALL = "Install uv, then run uv python install 3.13.";

/** The system Python may differ: uv can supply 3.13 on its own, which is all the book needs. */
async function viaUv(env: Env, problem: string): Promise<Check> {
  const found = await probe(env, "uv", ["python", "find", "3.13"]);
  if (found !== null && found.code === 0) {
    return check(
      "python",
      "ok",
      `Python 3.13 is available through uv (${problem})`,
    );
  }
  return problem.endsWith("not found")
    ? absent("python", problem, PYTHON_INSTALL)
    : check("python", "error", problem, PYTHON_INSTALL);
}

async function checkPython(env: Env): Promise<Check> {
  for (const cmd of ["python3", "python"]) {
    const result = await probe(env, cmd, ["--version"]);
    if (result === null) continue;
    const text = firstLine(result);
    const match = /(\d+)\.(\d+)/.exec(text);
    if (match?.[1] === "3" && match[2] === "13") {
      return check("python", "ok", text);
    }
    return await viaUv(
      env,
      `${text || cmd} found, but the book pins Python 3.13`,
    );
  }
  return await viaUv(env, "python was not found");
}

// #region docker
async function checkDocker(env: Env): Promise<Check> {
  const installed = await probe(env, "docker", ["--version"]);
  if (installed === null) {
    return absent(
      "docker",
      "docker was not found",
      "Optional until Chapter 13. Install Docker Desktop.",
    );
  }
  const daemon = await probe(env, "docker", ["info"]);
  if (daemon === null || daemon.code !== 0) {
    return absent(
      "docker",
      "docker is installed but the daemon is stopped",
      "Start Docker Desktop, then run this again.",
    );
  }
  return check("docker", "ok", firstLine(installed));
}
// #endregion docker

async function checkOllama(env: Env): Promise<Check> {
  const installed = await probe(env, "ollama", ["--version"]);
  if (installed === null) {
    return absent(
      "ollama",
      "ollama was not found",
      "Optional. Install Ollama (ollama.com).",
    );
  }
  const status = await env
    .httpStatus("http://localhost:11434/api/version")
    .catch(() => null);
  if (status === null) {
    return absent(
      "ollama",
      "ollama is installed but not answering on :11434",
      "Run ollama serve in another terminal.",
    );
  }
  return check("ollama", "ok", `server answered with HTTP ${status}`);
}

async function checkJupyter(env: Env): Promise<Check> {
  const result = await probe(env, "jupyter", ["--version"]);
  if (result === null || result.code !== 0) {
    return absent(
      "jupyter",
      "jupyter was not found",
      "Optional. uv tool install jupyterlab.",
    );
  }
  return check("jupyter", "ok", "jupyter is installed");
}

async function checkDenoKernel(env: Env): Promise<Check> {
  const result = await probe(env, "jupyter", ["kernelspec", "list"]);
  if (result === null || result.code !== 0) {
    return absent(
      "deno-kernel",
      "no Jupyter, so no kernels to list",
      "Optional. After jupyter: deno jupyter --install.",
    );
  }
  if (!/\bdeno\b/i.test(result.stdout)) {
    return absent(
      "deno-kernel",
      "no Deno kernel is registered",
      "Optional (TypeScript notebooks): deno jupyter --install.",
    );
  }
  return check("deno-kernel", "ok", "a Deno kernel is registered");
}

function checkCodespaces(env: Env): Check {
  if (env.environ.CODESPACES === "true") {
    return check("codespaces", "ok", "running in a GitHub Codespace");
  }
  return check(
    "codespaces",
    "optional-missing",
    "not in a Codespace (this is your own machine)",
    "Optional. A Codespace skips local installs.",
  );
}

// #region key
/** Report a key as present or absent. The value is never copied into the result. */
function checkKey(env: Env, name: string, variable: string): Check {
  const present = (env.environ[variable] ?? "").trim() !== "";
  return present
    ? check(name, "ok", `${variable} is set (value hidden)`)
    : check(name, "optional-missing", `${variable} is not set`, ONE_KEY);
}
// #endregion key

function checkRepo(env: Env): Check {
  return env.exists("compose.yaml")
    ? check("repo", "ok", "compose.yaml found; you are at the repository root")
    : check(
        "repo",
        "optional-missing",
        "compose.yaml not found here",
        "cd to the repository root before running make up.",
      );
}

export async function runDoctor(env: Env): Promise<Check[]> {
  const steps: Array<[string, () => Check | Promise<Check>]> = [
    ["node", () => checkNode(env)],
    [
      "pnpm",
      () =>
        checkVersioned(
          env,
          "pnpm",
          "pnpm",
          "Install pnpm 12 (corepack enable, or pnpm.io).",
        ),
    ],
    ["python", () => checkPython(env)],
    ["uv", () => checkVersioned(env, "uv", "uv", "Install uv (astral.sh/uv).")],
    [
      "git",
      () => checkVersioned(env, "git", "git", "Install git (git-scm.com)."),
    ],
    ["docker", () => checkDocker(env)],
    ["ollama", () => checkOllama(env)],
    ["jupyter", () => checkJupyter(env)],
    ["deno-kernel", () => checkDenoKernel(env)],
    ["codespaces", () => checkCodespaces(env)],
    [
      "anthropic-key",
      () => checkKey(env, "anthropic-key", "ANTHROPIC_API_KEY"),
    ],
    ["openai-key", () => checkKey(env, "openai-key", "OPENAI_API_KEY")],
    ["repo", () => checkRepo(env)],
  ];
  const checks: Check[] = [];
  for (const [name, step] of steps) {
    try {
      checks.push(await step());
    } catch {
      checks.push(
        absent(
          name,
          "this check could not run",
          "Run the tool by hand to see what is wrong.",
        ),
      );
    }
  }
  return checks;
}

// #region exit
/** 0 unless a required tool is missing or wrong. Optional problems never fail the doctor. */
export function exitCode(checks: Check[]): 0 | 1 {
  const required = REQUIRED as readonly string[];
  const bad = checks.some(
    (c) =>
      (c.status === "missing" || c.status === "error") &&
      required.includes(c.name),
  );
  return bad ? 1 : 0;
}
// #endregion exit

export function render(checks: Check[]): string {
  const lines = checks.map((c) => {
    const head = `${c.status.padEnd(16)} ${c.name}: ${c.detail}`;
    return c.nextStep ? `${head}\n${" ".repeat(17)}next: ${c.nextStep}` : head;
  });
  lines.push(
    exitCode(checks) === 0
      ? "All required tools found."
      : "A required tool is missing or too old: fix the lines above first.",
  );
  return lines.join("\n");
}
