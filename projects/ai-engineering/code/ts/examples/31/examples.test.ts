import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { failedStage, headSample } from "./observability.js";
import {
  anyValue,
  checkLine,
  exportLines,
  tracedRequest,
} from "./otel_export.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 31 examples", () => {
  for (const name of ["otel_export", "observability"]) {
    it(`${name} matches its recording and the Python track`, () => {
      const expected = readFileSync(
        new URL(`${name}.txt`, import.meta.url),
        "utf8",
      );
      expect(run([`examples/31/${name}.ts`])).toBe(expected);
      expect(expected).toBe(
        readFileSync(
          new URL(`../../../py/examples/31/${name}.txt`, import.meta.url),
          "utf8",
        ),
      );
    });
  }

  it("names spans by the GenAI conventions", () => {
    const names = tracedRequest("t", false).spans.map((s) => s.name);
    expect(names).toEqual([
      "POST /ask",
      "retrieval",
      "chat llama3.2",
      "execute_tool get_ticket",
      "chat llama3.2",
    ]);
  });

  it("encodes values the OTLP/JSON way", () => {
    expect(anyValue(11434)).toEqual({ intValue: "11434" });
    expect(anyValue(true)).toEqual({ boolValue: true });
    expect(anyValue(["stop"])).toEqual({
      arrayValue: { values: [{ stringValue: "stop" }] },
    });
  });

  it("writes one valid TracesData object per line", () => {
    const text = exportLines([
      tracedRequest("a", false),
      tracedRequest("b", true),
    ]);
    const lines = text.split("\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(text.endsWith("\n")).toBe(true);
    for (const line of lines) expect(checkLine(line)).toEqual([]);
    const span = JSON.parse(lines[1]).resourceSpans[0].scopeSpans[0].spans[3];
    expect(span.status).toEqual({
      code: 2,
      message: "get_ticket timed out after 5000 ms",
    });
    expect(span.kind).toBe(1);
  });

  it("catches a span that breaks the format", () => {
    const line = exportLines([tracedRequest("a", false)]).replace(
      /"kind":3/,
      '"kind":"SPAN_KIND_CLIENT"',
    );
    expect(checkLine(line)).toEqual(["chat llama3.2: kind is not an integer"]);
  });

  it("finds the first unhealthy stage and samples deterministically", () => {
    const spans = [
      { name: "authorization", status: "allow" },
      { name: "retrieval", status: "timeout" },
      { name: "generation", status: "skipped" },
    ];
    expect(failedStage({ spans } as never)).toBe("retrieval (timeout)");
    expect(headSample("KES-TRACE-001")).toBe(headSample("KES-TRACE-001"));
  });
});
