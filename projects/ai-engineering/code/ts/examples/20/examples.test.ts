import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MultiAgentSupervisor } from "./multi_agent.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 20 Examples: Multi-Agent Systems & Frameworks", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("multi_agent.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/20/multi_agent.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/20/multi_agent.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("orchestrates task across researcher, coder, and reviewer", async () => {
    const supervisor = new MultiAgentSupervisor();
    const logs = await supervisor.executeTask(
      "Implement and document an LRU cache algorithm",
    );

    expect(logs.some((l) => l.includes("[Supervisor] Inbound task"))).toBe(
      true,
    );
    expect(logs.some((l) => l.includes("[ResearchAgent] Completed"))).toBe(
      true,
    );
    expect(logs.some((l) => l.includes("[CodingAgent] Completed"))).toBe(true);
    expect(logs.some((l) => l.includes("[ReviewAgent] Completed"))).toBe(true);
    expect(logs.some((l) => l.includes("Approved by ReviewAgent"))).toBe(true);

    expect(supervisor.getContext("research")).toContain("O(1)");
    expect(supervisor.getContext("code")).toContain("LRUCache");
    expect(supervisor.getContext("review")).toContain("Edge cases");
  });

  it("uses recorded worker output, not authored strings inside nodes", async () => {
    const recorded = {
      responses: {
        create: async ({ input }: { input: Array<{ content: string }> }) => ({
          output: [
            {
              type: "message",
              role: "assistant",
              content: `CHANGED RECORDING for ${input[0]?.content}`,
            },
          ],
        }),
      },
    };
    const supervisor = new MultiAgentSupervisor(recorded);
    const logs = await supervisor.executeTask("A different task");
    expect(logs.join("\n")).toContain("CHANGED RECORDING for research");
    expect(logs.join("\n")).not.toContain("O(1) get/put");
    expect(supervisor.getContext("code")).toBe("CHANGED RECORDING for code");
  });

  it("runs the coordination example and matches both recordings", () => {
    const expected = readFileSync(
      new URL("coordination.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/20/coordination.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/20/coordination.txt", import.meta.url),
        "utf8",
      ),
    );
  });
});
