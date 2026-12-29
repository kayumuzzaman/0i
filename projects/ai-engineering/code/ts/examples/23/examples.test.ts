import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MockBrowserAgent } from "./browser_agent.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("Chapter 23 Examples: Computer Use & Browser Agents", () => {
  it("executes browser navigation, inspection, and approval flow", () => {
    const agent = new MockBrowserAgent();
    const logs = agent.run();

    expect(logs.some((l) => l.includes("Target URL"))).toBe(true);
    expect(logs.some((l) => l.includes("Parsed Accessibility Tree"))).toBe(
      true,
    );
    expect(logs.some((l) => l.includes("Action 1: fill textbox"))).toBe(true);
    expect(logs.some((l) => l.includes("REQUIRES_APPROVAL"))).toBe(true);
    expect(logs.some((l) => l.includes("ORDER_CONFIRMED"))).toBe(true);

    const expectedTxt = fs.readFileSync(
      path.join(__dirname, "browser_agent.txt"),
      "utf8",
    );
    expect(`${logs.join("\n")}\n`).toBe(expectedTxt);
  });

  it("runs the navigator harness and matches both recordings", async () => {
    const { execSync } = await import("node:child_process");
    const recorded = fs.readFileSync(
      path.join(__dirname, "navigator.txt"),
      "utf8",
    );
    const output = execSync("tsx examples/23/navigator.ts", {
      cwd: path.join(__dirname, "../.."),
      encoding: "utf8",
    });
    expect(output).toBe(recorded);
    expect(recorded).toBe(
      fs.readFileSync(
        path.join(__dirname, "../../../py/examples/23/navigator.txt"),
        "utf8",
      ),
    );
  });
});
