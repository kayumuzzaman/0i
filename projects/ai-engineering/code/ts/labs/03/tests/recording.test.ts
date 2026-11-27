import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));

it("the reference run matches its recording and the Python track", () => {
  const output = execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "labs/03/run.ts", "--solution"],
    { cwd: root, encoding: "utf8", timeout: 20_000 },
  );
  const expected = readFileSync(new URL("../run.txt", import.meta.url), "utf8");
  expect(output).toBe(expected);
  expect(expected).toBe(
    readFileSync(
      new URL("../../../../py/labs/03/run.txt", import.meta.url),
      "utf8",
    ),
  );
});
