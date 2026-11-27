import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (script: string, env: Record<string, string> = {}) =>
  execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", `snippets/09/${script}`],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, ...env },
    },
  );

test("the ChatOllama snippet returns the recorded reply offline", () => {
  expect(run("chat-ollama.ts")).toBe(
    "Quantisation stores a model's weights in fewer bits, which shrinks its memory footprint at some cost in accuracy.\n" +
      "EXAMPLE: recorded reply; no Ollama server was contacted\n",
  );
});
