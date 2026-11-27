import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { parseSse } from "../../labs/07/solution/chatkit.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[], input = "") =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
    input,
  });

for (const name of ["streams", "settings", "cache_cost"]) {
  test(`${name} matches its recording and the Python track`, () => {
    const expected = readFileSync(
      new URL(`${name}.txt`, import.meta.url),
      "utf8",
    );
    expect(run([`examples/07/${name}.ts`])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL(`../../../py/examples/07/${name}.txt`, import.meta.url),
        "utf8",
      ),
    );
  });
}

test("the SSE parser copes with CRLF, comments, multi-line data and any chunking", async () => {
  const text =
    ": keep-alive\r\nevent: a\r\ndata: one\r\ndata: two\r\n\r\ndata: [DONE]\n\n";
  for (const size of [1, 2, 5, text.length]) {
    async function* pieces() {
      for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
    }
    const events = [];
    for await (const event of parseSse(pieces())) events.push(event);
    expect(events).toEqual([
      { event: "a", data: "one\ntwo" },
      { event: null, data: "[DONE]" },
    ]);
  }
});

test("the CLI chat streams a recorded reply offline", () => {
  const out = run(["labs/07/chat.ts", "openai", "--solution"], "hi\n/quit\n");
  expect(out).toContain("EXAMPLE");
  expect(out).toContain("model> Pinning a model ID keeps behaviour stable");
  expect(out).toContain("[stop · 17 in · 52 out]");
});
