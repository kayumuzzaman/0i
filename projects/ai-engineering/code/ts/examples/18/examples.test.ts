import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  fromResponsesItems,
  type ResponsesItem,
} from "../../shared/agents/index.ts";
import { runExample } from "./agent.ts";
import {
  assistantMessage,
  functionCall,
  mergeTurnMessages,
  RecordedResponsesProvider,
  type RecordedTurn,
  reactScript,
  reasoning,
  reasoningText,
} from "./recorded.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 18: ReAct example", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("agent.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/18/agent.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/18/agent.txt", import.meta.url),
        "utf8",
      ),
    );
  });

  it("records thoughts and tool actions in sequence", () => {
    const out = run(["examples/18/agent.ts"]);
    expect(out).toContain("--- Step 1 ---");
    expect(out).toContain("Action: get_disk_usage");
    expect(out).toContain("--- Step 2 ---");
    expect(out).toContain("Action: get_top_directories");
    expect(out).toContain("--- Step 3 ---");
    expect(out).toContain(
      "Final Answer: The /data partition has 120 GB available",
    );
  });

  it("executes the planned tool calls from recorded wire items", async () => {
    const provider = new RecordedResponsesProvider(reactScript);
    const lines = await runExample(provider);
    expect(provider.calls).toHaveLength(3);

    // Turn 1's recorded function_call really becomes an executed action.
    const turn1 = mergeTurnMessages(fromResponsesItems(reactScript[0].output));
    expect(turn1.toolCalls?.[0]?.name).toBe("get_disk_usage");
    expect(lines).toContain('Action: get_disk_usage({"partition":"/data"})');

    // The second request carries the first tool result as a function_call_output.
    const secondInput = provider.calls[1].input as ResponsesItem[];
    expect(secondInput.some((i) => i.type === "function_call_output")).toBe(
      true,
    );
  });

  it("reflections come from recorded reasoning, not authored text", () => {
    const turn = mergeTurnMessages(fromResponsesItems(reactScript[1].output));
    const thought = reasoningText(turn.reasoningItems ?? []);
    expect(thought).toContain("76%");
    // A different recorded reasoning yields a different reflection.
    const changed: RecordedTurn = {
      output: [
        reasoning("A completely different observation."),
        assistantMessage("done"),
      ],
      inputTokens: 1,
      outputTokens: 1,
    };
    const changedThought = reasoningText(
      mergeTurnMessages(fromResponsesItems(changed.output)).reasoningItems ??
        [],
    );
    expect(changedThought).toBe("A completely different observation.");
  });

  it("a changed recorded call changes the action (no canned output)", async () => {
    const changedScript: RecordedTurn[] = [
      {
        output: [
          functionCall("get_disk_usage", "call_x", { partition: "/other" }),
        ],
        inputTokens: 10,
        outputTokens: 10,
      },
      {
        output: [assistantMessage("No such partition.")],
        inputTokens: 10,
        outputTokens: 10,
      },
    ];
    const lines = await runExample(
      new RecordedResponsesProvider(changedScript),
    );
    expect(lines.join("\n")).toContain(
      'get_disk_usage({"partition":"/other"})',
    );
    expect(lines.join("\n")).toContain("Partition /other not found");
  });
});

describe("Chapter 18: the agent loop over the Provider contract", () => {
  it("matches its recording and the Python track", async () => {
    const { main } = await import("./loop.ts");
    const ts = readFileSync(
      new URL("./loop.txt", import.meta.url),
      "utf-8",
    ).trim();
    const py = readFileSync(
      new URL("../../../py/examples/18/loop.txt", import.meta.url),
      "utf-8",
    ).trim();
    expect((await main()).join("\n")).toBe(ts);
    expect(py).toBe(ts);
  });

  it("refuses a run that does not send the observation back", async () => {
    const { RecordedProvider, SCENARIOS, runAgent } = await import("./loop.ts");
    const s = SCENARIOS["open P1 issues"];
    const inner = new RecordedProvider(s.turns);
    const forgetful = {
      ...inner,
      chat: (messages: { role: string; content: string }[], options: unknown) =>
        inner.chat(
          messages.filter((m) => !m.content.startsWith("Observation")) as never,
          options as never,
        ),
    };
    await expect(
      runAgent(forgetful as never, s.question, s.budget, () => {}),
    ).rejects.toThrow(/unrecorded request/);
  });

  it("lets the model retry a call that failed, but not one that was answered", async () => {
    const { RecordedProvider, runAgent } = await import("./loop.ts");
    const turn = (issue: string) => ({
      check: () => null,
      text: "",
      calls: [["incident_for_issue", `{"issue_id":"${issue}"}`]] as [
        string,
        string,
      ][],
      tokens: [10, 10] as [number, number],
    });
    const budget = { maxSteps: 5, maxTokens: 1000, maxErrors: 2 };
    // This issue has no incident, so the call fails each time. The error limit
    // ends the run, not the guard for answered calls.
    const failing = new RecordedProvider([turn("KES-X"), turn("KES-X")]);
    const failed = await runAgent(failing, "Q", budget, () => {});
    expect(failed.stop).toBe("too_many_errors");
    expect(failed.steps).toBe(2);
    const answered = new RecordedProvider([
      turn("KES-ISSUE-003"),
      turn("KES-ISSUE-003"),
    ]);
    const repeated = await runAgent(answered, "Q", budget, () => {});
    expect(repeated.stop).toBe("repeated_call");
  });

  it("sorts the keys of objects inside a list too", async () => {
    const { canonical } = await import("./loop.ts");
    expect(canonical('{"b":[{"y":1,"x":[{"d":1,"c":2}]}],"a":null}')).toBe(
      '{"a":null,"b":[{"x":[{"c":2,"d":1}],"y":1}]}',
    );
  });

  it("turns arguments that are not an object into an observation", async () => {
    const { runTool } = await import("./loop.ts");
    for (const args of ["null", "5", "[]", '"issue_id"']) {
      const result = runTool("incident_for_issue", args);
      expect(result.ok, args).toBe(false);
      expect(result.text).toContain("JSON object");
    }
  });
});
