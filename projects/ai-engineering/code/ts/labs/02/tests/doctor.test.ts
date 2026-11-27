import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type { Check, Env, RunResult } from "../env.ts";
import type * as Solution from "../solution/index.ts";

const { runDoctor, exitCode, render } = await load<typeof Solution>("index");

const SECRET = "sk-test-SECRET-1234567890";

type Overrides = {
  commands?: Record<string, RunResult | null | "throw">;
  environ?: Record<string, string | undefined>;
  ollama?: number | null;
  files?: string[];
};

/** A machine where every required tool is fine and nothing optional exists. */
function fakeEnv(over: Overrides = {}): Env {
  const commands: Record<string, RunResult | null | "throw"> = {
    "node --version": { code: 0, stdout: "v26.13.0\n" },
    "pnpm --version": { code: 0, stdout: "12.18.0\n" },
    "python3 --version": { code: 0, stdout: "Python 3.13.1\n" },
    "uv --version": { code: 0, stdout: "uv 0.13.4\n" },
    "git --version": { code: 0, stdout: "git version 2.50.0\n" },
    ...over.commands,
  };
  return {
    async run(cmd, args) {
      const answer = commands[`${cmd} ${args.join(" ")}`];
      if (answer === "throw") throw new Error("probe exploded");
      return answer ?? null;
    },
    environ: over.environ ?? {},
    exists: (path) => (over.files ?? ["compose.yaml"]).includes(path),
    portOpen: async () => false,
    httpStatus: async () => (over.ollama === undefined ? null : over.ollama),
  };
}

const byName = (checks: Check[], name: string): Check => {
  const found = checks.find((c) => c.name === name);
  if (!found) throw new Error(`no check named ${name}`);
  return found;
};

it("checkpoint 1: required tools are ok, missing, or wrong", async () => {
  const ok = await runDoctor(fakeEnv());
  for (const name of ["node", "pnpm", "python", "uv", "git"]) {
    expect(byName(ok, name).status).toBe("ok");
  }
  const noPnpm = await runDoctor(
    fakeEnv({ commands: { "pnpm --version": null } }),
  );
  expect(byName(noPnpm, "pnpm").status).toBe("missing");
  expect(byName(noPnpm, "pnpm").nextStep).not.toBe("");
  const oldNode = await runDoctor(
    fakeEnv({
      commands: { "node --version": { code: 0, stdout: "v24.2.0\n" } },
    }),
  );
  expect(byName(oldNode, "node").status).toBe("error");
  const wrongPython = await runDoctor(
    fakeEnv({
      commands: { "python3 --version": { code: 0, stdout: "Python 3.11.9\n" } },
    }),
  );
  expect(byName(wrongPython, "python").status).toBe("error");
});

it("uv can supply Python 3.13 when the system Python differs", async () => {
  const checks = await runDoctor(
    fakeEnv({
      commands: {
        "python3 --version": { code: 0, stdout: "Python 3.15.2\n" },
        "uv python find 3.13": { code: 0, stdout: "/x/python3.13\n" },
      },
    }),
  );
  expect(byName(checks, "python").status).toBe("ok");
  expect(exitCode(checks)).toBe(0);
});

it("test_doctor_missing_tools_reports_not_crashes", async () => {
  const checks = await runDoctor(fakeEnv());
  for (const name of [
    "docker",
    "ollama",
    "jupyter",
    "deno-kernel",
    "codespaces",
    "anthropic-key",
    "openai-key",
  ]) {
    const found = byName(checks, name);
    expect(found.status, name).toBe("optional-missing");
    expect(found.nextStep, name).not.toBe("");
    expect(found.detail, name).not.toBe("");
  }
  expect(exitCode(checks)).toBe(0);
  const text = render(checks);
  expect(text).toContain("docker");
  expect(text).not.toContain("undefined");
  expect(text).not.toContain("NaN");
});

it("an installed docker with its daemon down, or ollama with no server, is optional-missing", async () => {
  const checks = await runDoctor(
    fakeEnv({
      commands: {
        "docker --version": { code: 0, stdout: "Docker version 29.1.0\n" },
        "docker info": { code: 1, stdout: "" },
        "ollama --version": { code: 0, stdout: "ollama version 0.40.16\n" },
      },
    }),
  );
  expect(byName(checks, "docker").status).toBe("optional-missing");
  expect(byName(checks, "docker").detail).toContain("daemon");
  expect(byName(checks, "ollama").status).toBe("optional-missing");
  expect(byName(checks, "ollama").nextStep).toContain("ollama serve");
  const up = await runDoctor(
    fakeEnv({
      ollama: 200,
      commands: {
        "docker --version": { code: 0, stdout: "Docker version 29.1.0\n" },
        "docker info": { code: 0, stdout: "ok" },
        "ollama --version": { code: 0, stdout: "ollama version 0.40.16\n" },
      },
    }),
  );
  expect(byName(up, "docker").status).toBe("ok");
  expect(byName(up, "ollama").status).toBe("ok");
});

it("a probe that throws is reported, not raised", async () => {
  const checks = await runDoctor(
    fakeEnv({
      commands: { "docker --version": "throw", "uv --version": "throw" },
    }),
  );
  expect(byName(checks, "docker").status).toBe("optional-missing");
  expect(byName(checks, "uv").status).toBe("missing");
  expect(exitCode(checks)).toBe(1);
});

it("test_doctor_required_missing_exits_1", async () => {
  for (const command of [
    "node --version",
    "pnpm --version",
    "python3 --version",
    "uv --version",
    "git --version",
  ]) {
    const checks = await runDoctor(fakeEnv({ commands: { [command]: null } }));
    expect(exitCode(checks), command).toBe(1);
    expect(render(checks)).toContain("next:");
  }
});

it("python is found through the python fallback when python3 is absent", async () => {
  const checks = await runDoctor(
    fakeEnv({
      commands: {
        "python3 --version": null,
        "python --version": { code: 0, stdout: "Python 3.13.0\n" },
      },
    }),
  );
  expect(byName(checks, "python").status).toBe("ok");
});

it("test_doctor_never_prints_key_values", async () => {
  const env = fakeEnv({
    environ: {
      ANTHROPIC_API_KEY: SECRET,
      OPENAI_API_KEY: `${SECRET}-two`,
      CODESPACES: "true",
    },
  });
  const checks = await runDoctor(env);
  expect(byName(checks, "anthropic-key").status).toBe("ok");
  expect(byName(checks, "openai-key").status).toBe("ok");
  expect(byName(checks, "codespaces").status).toBe("ok");
  const everything = JSON.stringify(checks) + render(checks);
  expect(everything).not.toContain("SECRET");
  expect(everything).not.toContain("sk-test");
});

it("an empty key counts as absent", async () => {
  const checks = await runDoctor(
    fakeEnv({ environ: { ANTHROPIC_API_KEY: "  " } }),
  );
  expect(byName(checks, "anthropic-key").status).toBe("optional-missing");
});
