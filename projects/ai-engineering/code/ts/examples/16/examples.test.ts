import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  fromResponsesItems,
  type ResponsesItem,
  ToolRegistry,
  toResponsesFunctionCallOutput,
  toResponsesItems,
} from "../../shared/agents/index.ts";
import {
  lookupIssueTool,
  RecordedResponsesProvider,
  recordedScript,
  runExample,
} from "./tools.ts";

describe("Chapter 16: Tools examples", () => {
  it("matches its recording and the Python track", () => {
    const recorded = readFileSync(
      new URL("./tools.txt", import.meta.url),
      "utf-8",
    ).trim();

    const output = execSync("tsx examples/16/tools.ts", {
      cwd: new URL("../..", import.meta.url).pathname,
      encoding: "utf-8",
    }).trim();

    expect(output).toBe(recorded);
  });

  it("turns a recorded Responses function_call into an executed tool call", async () => {
    const provider = new RecordedResponsesProvider(recordedScript);
    await runExample(provider);
    expect(provider.calls.length).toBe(2);

    // The recorded wire item becomes a neutral tool call, not a canned string.
    const [firstMessage] = fromResponsesItems(recordedScript[0]);
    const call = firstMessage?.toolCalls?.[0];
    expect(call?.name).toBe(lookupIssueTool.name);
    expect(call?.arguments).toBe('{"issue_id":"KES-ISSUE-001"}');

    if (!call) {
      throw new Error("expected a tool call in the recorded Responses item");
    }
    const result = await new ToolRegistry()
      .register(lookupIssueTool)
      .execute(call);
    expect(result.isError).toBe(false);
    // The value comes from the tool implementation, so a changed tool changes it.
    expect(result.result).toEqual(
      await lookupIssueTool.execute({ issue_id: "KES-ISSUE-001" }),
    );

    const feedback = toResponsesFunctionCallOutput(result);
    expect(feedback.type).toBe("function_call_output");
    expect(feedback.call_id).toBe(call?.id);
    expect(feedback.output).toContain("Status filter hides open workspaces");

    // The second provider request actually carries that feedback item.
    const secondRequestItems = provider.calls[1]?.input as ResponsesItem[];
    expect(
      secondRequestItems.some((i) => i.type === "function_call_output"),
    ).toBe(true);
  });

  it("preserves opaque reasoning items across a Responses round trip", () => {
    const messages = fromResponsesItems(recordedScript[0]);
    const roundTrip = toResponsesItems(messages);
    expect(roundTrip.filter((i) => i.type === "reasoning")).toHaveLength(1);
    expect(roundTrip.find((i) => i.type === "function_call")).toBeDefined();
  });
});
