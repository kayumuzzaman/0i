import {
  type Check,
  type Env,
  REQUIRED,
  type RunResult,
  type Status,
} from "../env.ts";

// Lab 02: the doctor. Read env.ts first: every probe goes through the injected
// `Env`, so the tests can pretend any machine you like.
//
// Checkpoints (the tests are in ../tests/doctor.test.ts):
//   1. The five required tools: node 26+, pnpm, python 3.13, uv, git.
//      Absent -> "missing". Present but wrong (old Node, other Python) -> "error".
//      Python is also "ok" when `uv python find 3.13` succeeds: uv can supply it.
//   2. The optional tools: docker (installed AND daemon up), ollama (installed AND
//      server answering), jupyter, the Deno kernel, Codespaces, the two API keys
//      and `compose.yaml`. Anything wrong is "optional-missing" with a non-empty
//      nextStep. No check may throw, even if env.run itself throws.
//   3. exitCode(): 1 only when a REQUIRED check is "missing" or "error", else 0.
//      render(): one block per check. Keys are reported present or absent only:
//      a key's value must never appear in a Check or in the rendered text.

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

function absent(name: string, detail: string, nextStep: string): Check {
  const required = (REQUIRED as readonly string[]).includes(name);
  return check(
    name,
    required ? "missing" : "optional-missing",
    detail,
    nextStep,
  );
}

/** A finished example to copy from: checkpoint 1 for node. */
async function checkNode(env: Env): Promise<Check> {
  const result = await probe(env, "node", ["--version"]);
  if (result === null) {
    return absent(
      "node",
      "node was not found",
      "Install Node 26 (nvm install 26, or nodejs.org).",
    );
  }
  const text = result.stdout.trim();
  const major = Number(/^v?(\d+)\./.exec(text)?.[1]);
  if (!Number.isInteger(major) || major < 26) {
    return check(
      "node",
      "error",
      `${text} is too old; this book needs Node 26 or later`,
      "Install Node 26 (nvm install 26) and open a new terminal.",
    );
  }
  return check("node", "ok", text);
}

export async function runDoctor(env: Env): Promise<Check[]> {
  // TODO checkpoint 1: pnpm, python, uv, git (see checkNode for the pattern).
  // TODO checkpoint 2: the optional tools, each wrapped so it can never throw.
  return [await checkNode(env)];
}

export function exitCode(_checks: Check[]): 0 | 1 {
  throw new Error(
    "TODO checkpoint 3: return 1 only for a failed required tool",
  );
}

export function render(_checks: Check[]): string {
  throw new Error("TODO checkpoint 3: one block per check, never a key value");
}
