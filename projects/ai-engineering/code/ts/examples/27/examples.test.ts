import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

for (const name of ["chat_template", "lora", "distil_set"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/27/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/27/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the loss is computed on the assistant's reply and nothing else", () => {
  const out = readFileSync(
    new URL("chat_template.txt", import.meta.url),
    "utf8",
  );
  expect(out).toContain(
    'the text {"category":"bug","priority":"P2","route":"engineering"}<|im_end|>\\n',
  );
});

test("the parameter count agrees with the model card's 0.49B", () => {
  const out = readFileSync(new URL("lora.txt", import.meta.url), "utf8");
  expect(out).toContain("parameters: 494,032,768 (0.49B)");
  expect(out).toContain("the same to 12 decimal places: yes");
});

test("no held-out ticket reaches the distillation set", () => {
  const out = readFileSync(new URL("distil_set.txt", import.meta.url), "utf8");
  expect(out).toContain("KES-TICKET-0081  drop  ticket is in the test split");
  expect(out).toContain("Kept 5 of 12 replies.");
});
