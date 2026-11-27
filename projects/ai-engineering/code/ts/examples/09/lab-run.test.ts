import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("the lab's offline run matches its recorded output and the Python track", () => {
  const env = { ...process.env };
  delete env.LIVE;
  const output = execFileSync(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "labs/09/run.ts", "--solution"],
    { cwd: root, encoding: "utf8", timeout: 10_000, env },
  );
  const expected = readFileSync(
    new URL("../../labs/09/run.txt", import.meta.url),
    "utf8",
  );
  expect(output).toBe(expected);
  expect(expected).toBe(
    readFileSync(
      new URL("../../../py/labs/09/run.txt", import.meta.url),
      "utf8",
    ),
  );
});
