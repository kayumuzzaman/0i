import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (script: string) =>
  execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", `snippets/09/${script}`],
    { cwd: root, encoding: "utf8", timeout: 30_000 },
  );

test("the browser-model snippet loads, generates and unloads offline", () => {
  expect(run("browser-model.ts")).toBe(
    "EXAMPLE: Quantisation stores a model's weights in fewer bits, which shrinks its memory footprint at some cost in accuracy.\n",
  );
});
