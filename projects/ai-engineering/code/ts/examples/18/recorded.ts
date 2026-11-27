/**
 * Recorded Responses API fixture for the Chapter 18 ReAct example/lab.
 *
 * The seam is typed from the installed OpenAI SDK's `responses.create`.
 * Every turn is recorded provider output (Responses wire items); the agent
 * converts them with the shared converters and executes the tool calls.
 */

import type OpenAI from "openai";
import type { AgentMessage, ResponsesItem } from "../../shared/agents/index.ts";

export type ResponsesParams = Parameters<OpenAI["responses"]["create"]>[0];

export interface RecordedTurn {
  output: ResponsesItem[];
  inputTokens: number;
  outputTokens: number;
}

export interface ResponsesSeam {
  responses: {
    create(params: ResponsesParams): Promise<RecordedTurn>;
  };
}

export class RecordedResponsesProvider implements ResponsesSeam {
  readonly responses: ResponsesSeam["responses"];
  readonly calls: ResponsesParams[] = [];

  constructor(private readonly script: readonly RecordedTurn[]) {
    this.responses = {
      create: async (params: ResponsesParams) => {
        this.calls.push(params);
        const turn = this.calls.length - 1;
        if (turn >= this.script.length) {
          throw new Error("Recorded provider script exhausted");
        }
        const recorded = this.script[turn];
        return {
          output: [...recorded.output],
          inputTokens: recorded.inputTokens,
          outputTokens: recorded.outputTokens,
        };
      },
    };
  }
}

/**
 * A provider turn may convert to several neutral messages (a reasoning item
 * before a message becomes two). Merge them into one assistant message so the
 * loop sees one response per recorded turn.
 */
export function mergeTurnMessages(
  messages: readonly AgentMessage[],
): AgentMessage {
  const merged: AgentMessage = { role: "assistant", content: "" };
  for (const message of messages) {
    if (message.content) merged.content = message.content;
    if (message.toolCalls) {
      merged.toolCalls = [...(merged.toolCalls ?? []), ...message.toolCalls];
    }
    if (message.reasoningItems) {
      merged.reasoningItems = [
        ...(merged.reasoningItems ?? []),
        ...message.reasoningItems,
      ];
    }
  }
  return merged;
}

/** Read the reasoning summary a recording attached to an assistant message. */
export function reasoningText(items: readonly ResponsesItem[]): string {
  const text: string[] = [];
  for (const item of items) {
    if (item.type !== "reasoning") continue;
    const summary = item.summary;
    if (Array.isArray(summary)) {
      for (const part of summary) {
        if (
          part &&
          typeof part === "object" &&
          (part as { type?: unknown }).type === "summary_text" &&
          typeof (part as { text?: unknown }).text === "string"
        ) {
          text.push((part as { text: string }).text);
        }
      }
    }
  }
  return text.join(" ");
}

export function functionCall(
  name: string,
  id: string,
  args: object,
): ResponsesItem {
  return {
    type: "function_call",
    call_id: id,
    name,
    arguments: JSON.stringify(args),
  };
}

export function reasoning(summary: string): ResponsesItem {
  return {
    type: "reasoning",
    id: `rs_${summary.length}`,
    summary: [{ type: "summary_text", text: summary }],
  };
}

export function assistantMessage(content: string): ResponsesItem {
  return { type: "message", role: "assistant", content };
}

/** Three recorded turns: plan + tool call, reflection + tool call, final answer. */
export const reactScript: readonly RecordedTurn[] = [
  {
    output: [
      reasoning("I need to inspect the disk usage on the /data partition."),
      functionCall("get_disk_usage", "call_1", { partition: "/data" }),
    ],
    inputTokens: 120,
    outputTokens: 40,
  },
  {
    output: [
      reasoning(
        "Disk usage on /data is 76% (120 GB free of 500 GB). Checking largest directories.",
      ),
      functionCall("get_top_directories", "call_2", {
        partition: "/data",
        limit: 3,
      }),
    ],
    inputTokens: 220,
    outputTokens: 45,
  },
  {
    output: [
      reasoning(
        "The largest consumers are /data/logs (180 GB) and /data/backups (120 GB).",
      ),
      assistantMessage(
        "The /data partition has 120 GB available out of 500 GB (76% utilized, warning threshold reached). Top consumers: /data/logs (180 GB) and /data/backups (120 GB).",
      ),
    ],
    inputTokens: 320,
    outputTokens: 60,
  },
];
