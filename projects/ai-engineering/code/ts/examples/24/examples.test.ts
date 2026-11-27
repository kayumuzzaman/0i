import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Chapter 24: MCP examples", () => {
  it("matches its recording and the Python track", () => {
    const recorded = readFileSync(
      new URL("./mcp.txt", import.meta.url),
      "utf-8",
    ).trim();

    const output = execSync("tsx examples/24/mcp.ts", {
      cwd: new URL("../..", import.meta.url).pathname,
      encoding: "utf-8",
    }).trim();

    expect(output).toBe(recorded);
  });
});
