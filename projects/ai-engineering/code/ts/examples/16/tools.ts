/**
 * Chapter 16: Tools and Function Calling example (TypeScript track).
 *
 * The provider is a recorded Responses API fixture injected at a typed seam.
 * The seam uses the installed OpenAI SDK's `responses.create` parameter type;
 * the wire items are converted with the shared Responses converters. No
 * network call, model, or key is involved.
 */

import type OpenAI from "openai";
import {
  type AgentMessage,
  fromResponsesItems,
  type ResponsesItem,
  type ToolDefinition,
  ToolRegistry,
  toResponsesItems,
  toResponsesTools,
} from "../../shared/agents/index.ts";

/** The request shape of the installed SDK's Responses API. */
export type ResponsesParams = Parameters<OpenAI["responses"]["create"]>[0];

/** A typed provider seam: the part of the SDK we drive offline. */
export interface ResponsesSeam {
  responses: {
    create(params: ResponsesParams): Promise<{ output: ResponsesItem[] }>;
  };
}

/** Recorded provider output, one turn per call. */
export class RecordedResponsesProvider implements ResponsesSeam {
  readonly responses: ResponsesSeam["responses"];
  readonly calls: ResponsesParams[] = [];

  constructor(private readonly script: readonly (readonly ResponsesItem[])[]) {
    this.responses = {
      create: async (params: ResponsesParams) => {
        this.calls.push(params);
        const turn = this.calls.length - 1;
        if (turn >= this.script.length) {
          throw new Error("Recorded provider script exhausted");
        }
        return { output: [...this.script[turn]] };
      },
    };
  }
}

// #region demo
export const lookupIssueTool: ToolDefinition<{ issue_id: string }> = {
  name: "lookup_issue",
  description: "Find an issue by its identifier",
  parameters: {
    type: "object" as const,
    properties: { issue_id: { type: "string" } },
    required: ["issue_id"],
  },
  execute: ({ issue_id }: { issue_id: string }) => ({
    id: issue_id,
    title: "Status filter hides open workspaces",
    status: "in_progress",
    priority: "P2",
  }),
};

/** Recorded Responses items: a tool call with reasoning, then the final message. */
export const recordedScript: readonly (readonly ResponsesItem[])[] = [
  [
    {
      type: "reasoning",
      id: "rs_1",
      summary: [{ type: "summary_text", text: "Look up the issue." }],
    },
    {
      type: "function_call",
      call_id: "call_abc123",
      name: "lookup_issue",
      arguments: '{"issue_id":"KES-ISSUE-001"}',
    },
  ],
  [
    {
      type: "message",
      role: "assistant",
      content: "Issue KES-ISSUE-001: Status filter hides open workspaces (P2).",
    },
  ],
];

export async function runExample(
  provider: ResponsesSeam = new RecordedResponsesProvider(recordedScript),
): Promise<string[]> {
  const registry = new ToolRegistry().register(
    lookupIssueTool as ToolDefinition,
  );
  const lines: string[] = [];

  // 1. Wire-format conversion uses the Responses (flat) tool shape.
  const responsesTools = toResponsesTools([lookupIssueTool as ToolDefinition], {
    strict: false,
  });
  lines.push(`Registered tool: ${lookupIssueTool.name}`);
  lines.push(`Responses tool type: ${responsesTools[0].type}`);
  lines.push(`Responses tool strict: ${responsesTools[0].strict}`);

  // 2. Send the user turn through the typed provider seam.
  let history: AgentMessage[] = [
    { role: "user", content: "Find KES-ISSUE-001 for me." },
  ];
  const first = await provider.responses.create({
    model: "recorded-fixture",
    input: toResponsesItems(history) as ResponsesParams["input"],
    tools: responsesTools,
  });
  const firstMessages = fromResponsesItems(first.output);
  const call = firstMessages.flatMap((m) => m.toolCalls ?? [])[0];
  if (!call) throw new Error("Recorded provider did not request a tool call");
  lines.push(`Tool call ID: ${call.id}`);

  // 3. Execute the recorded call through the safe tool harness.
  const result = await registry.execute(call);
  lines.push(`Execution error: ${result.isError}`);
  lines.push(`Result title: ${(result.result as { title: string }).title}`);

  // 4. Feed the result back as a function_call_output item and continue.
  history = [
    ...history,
    ...firstMessages,
    {
      role: "tool",
      content: "",
      toolResult: result,
    },
  ];
  const feedback = toResponsesItems(history);
  const outputItem = feedback.find((i) => i.type === "function_call_output");
  lines.push(`Feedback item: ${outputItem?.type}`);
  lines.push(`Feedback call id: ${String(outputItem?.call_id)}`);

  const second = await provider.responses.create({
    model: "recorded-fixture",
    input: feedback as ResponsesParams["input"],
    tools: responsesTools,
  });
  const finalMessages = fromResponsesItems(second.output);
  lines.push(`Final: ${finalMessages.at(-1)?.content ?? ""}`);

  // The reasoning item from the first turn must survive the round trip.
  const roundTrip = toResponsesItems(firstMessages);
  lines.push(
    `Reasoning preserved: ${roundTrip.some((i) => i.type === "reasoning")}`,
  );

  return lines;
}

// #endregion demo

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const line of await runExample()) console.log(line);
}
