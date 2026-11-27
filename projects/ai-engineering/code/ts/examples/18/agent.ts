/**
 * Chapter 18: ReAct Agent Loop Example (TypeScript track)
 *
 * A self-contained Reason + Act loop. The model is a recorded Responses
 * fixture injected at a typed SDK seam: its reasoning becomes the Thought,
 * its function_call items become Actions, tool results become Observations,
 * and the final recorded message is the answer.
 */

import {
  type AgentMessage,
  fromResponsesItems,
  type ToolDefinition,
  ToolRegistry,
  toResponsesItems,
  toResponsesTools,
} from "../../shared/agents/index.ts";
import {
  mergeTurnMessages,
  RecordedResponsesProvider,
  type ResponsesParams,
  type ResponsesSeam,
  reactScript,
  reasoningText,
} from "./recorded.ts";

function stableJson(obj: unknown): string {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return `[${obj.map(stableJson).join(",")}]`;
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  return `{${keys
    .map(
      (k) =>
        `${JSON.stringify(k)}:${stableJson((obj as Record<string, unknown>)[k])}`,
    )
    .join(",")}}`;
}

const tools = new ToolRegistry();

const diskTool: ToolDefinition<{ partition: string }> = {
  name: "get_disk_usage",
  description: "Get disk capacity and usage for a given partition",
  parameters: {
    type: "object",
    properties: { partition: { type: "string" } },
    required: ["partition"],
  },
  execute: ({ partition }) =>
    partition === "/data"
      ? {
          partition: "/data",
          totalGb: 500,
          usedGb: 380,
          availableGb: 120,
          percentUsed: 76,
        }
      : { error: `Partition ${partition} not found` },
};

const topDirTool: ToolDefinition<{ partition: string; limit: number }> = {
  name: "get_top_directories",
  description: "Get largest directories within a partition",
  parameters: {
    type: "object",
    properties: {
      partition: { type: "string" },
      limit: { type: "number" },
    },
    required: ["partition", "limit"],
  },
  execute: () => ({
    directories: [
      { path: "/data/logs", sizeGb: 180 },
      { path: "/data/backups", sizeGb: 120 },
      { path: "/data/db", sizeGb: 80 },
    ],
  }),
};

tools.register(diskTool);
tools.register(topDirTool);

export async function runExample(
  provider: ResponsesSeam = new RecordedResponsesProvider(reactScript),
): Promise<string[]> {
  const task = "Inspect system status and check disk usage on /data.";
  const lines: string[] = [`Task: ${task}`, ""];
  const messages: AgentMessage[] = [
    { role: "system", content: "You are a ReAct systems administrator agent." },
    { role: "user", content: task },
  ];
  const responsesTools = toResponsesTools(tools.list());
  let step = 0;

  while (step < 5) {
    step += 1;
    lines.push(`--- Step ${step} ---`);
    const recorded = await provider.responses.create({
      model: "recorded-fixture",
      input: toResponsesItems(messages) as ResponsesParams["input"],
      tools: responsesTools,
    });
    const messagesFromProvider = fromResponsesItems(recorded.output);
    const response = mergeTurnMessages(messagesFromProvider);
    if (
      !response.content &&
      !response.toolCalls?.length &&
      !response.reasoningItems?.length
    )
      break;

    const thought =
      reasoningText(response.reasoningItems ?? []) || response.content;
    if (thought) lines.push(`Thought: ${thought}`);

    const calls = response.toolCalls ?? [];
    if (calls.length === 0) {
      lines.push(`Final Answer: ${response.content}`);
      break;
    }

    messages.push(response);
    for (const call of calls) {
      const args =
        typeof call.arguments === "string"
          ? (JSON.parse(call.arguments) as Record<string, unknown>)
          : call.arguments;
      lines.push(`Action: ${call.name}(${stableJson(args)})`);
      const obs = await tools.execute(call);
      const obsStr = stableJson(obs.result);
      lines.push(`Observation: ${obsStr}`);
      messages.push({ role: "tool", content: obsStr, toolResult: obs });
    }
    lines.push("");
  }

  return lines;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of await runExample()) console.log(line);
}
