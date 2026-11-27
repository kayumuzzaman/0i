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
});
