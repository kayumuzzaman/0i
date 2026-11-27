import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (script: string) =>
  execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", `snippets/07/${script}`],
    { cwd: root, encoding: "utf8", timeout: 30_000 },
  );

test("the LangChain snippet replays the recorded reply offline", () => {
  expect(run("langchain.ts")).toBe(
    "Pinning a model ID keeps behaviour stable until you choose to test and move to a newer model.",
  );
});
