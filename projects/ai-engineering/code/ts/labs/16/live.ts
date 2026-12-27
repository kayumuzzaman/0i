/**
 * Lab 16, one agent turn over the real tools: offline, or against a local model.
 *
 *   pnpm exec tsx labs/16/live.ts               # your starter, offline
 *   pnpm exec tsx labs/16/live.ts --solution    # the reference code, offline
 *   LIVE=1 pnpm exec tsx labs/16/live.ts --solution   # a local model picks the calls
 *
 * Offline, the turn replays a recorded two-step script: one `search_issues` call,
 * then the answer. With `LIVE=1` the same loop (`runAgentTurn`) gets its next
 * message from a local model through `shared/live`: the model sees the two tools,
 * chooses the calls itself, and the registry validates and runs them. A model that
 * names a tool that does not exist, or passes arguments the schema refuses, shows up
 * here as an error result, which is the thing to debug.
 */
import {
  type AgentMessage,
  MockAgentProvider,
  ToolRegistry,
} from "../../shared/agents/index.ts";
import {
  agentProviderFromEnv,
  isLive,
  liveConfig,
} from "../../shared/live/index.ts";
import type * as Solution from "./solution/tools.ts";

const args = process.argv.slice(2);
const useSolution = args.includes("--solution");
if (args.some((a) => a !== "--solution")) {
  console.error("usage: live.ts [--solution]");
  process.exit(2);
}
const tools: typeof Solution = await import(
  useSolution ? "./solution/tools.ts" : "./starter/tools.ts"
);

const QUESTION = "Are there any bugs with workspaces?";
const SYSTEM =
  "You answer questions about Kestrel issues. Use the tools to look things up, then answer in one or two sentences.";

/** The recorded script the offline run replays (EXAMPLE data, written by hand). */
const RECORDED: AgentMessage[] = [
  {
    role: "assistant",
    content: "Let me search for workspace issues.",
    toolCalls: [
      {
        id: "call-1",
        name: "search_issues",
        arguments: { query: "workspace", limit: 1 },
      },
    ],
  },
  {
    role: "assistant",
    content: "Found issue KES-ISSUE-001 regarding workspace status filter.",
  },
];

const registry = new ToolRegistry()
  .register(tools.createSearchIssuesTool())
  .register(tools.createSqlTool());
const provider = agentProviderFromEnv(
  new MockAgentProvider(RECORDED),
  registry.list(),
  SYSTEM,
);

const config = liveConfig();
console.log(
  isLive()
    ? `live: ${config.model} at ${config.baseUrl}`
    : "offline: recorded script",
);
const state = await tools.runAgentTurn({
  registry,
  provider,
  messages: [{ role: "user", content: QUESTION }],
  maxSteps: 5,
});
console.log(`status: ${state.status} after ${state.step} step(s)`);
for (const message of state.messages) {
  if (message.toolCalls?.length) {
    for (const call of message.toolCalls) {
      const shown =
        typeof call.arguments === "string"
          ? call.arguments
          : JSON.stringify(call.arguments);
      console.log(`${message.role}: call ${call.name} ${shown}`);
    }
  } else if (message.role === "tool") {
    console.log(`tool: ${message.content.slice(0, 160)}`);
  } else {
    console.log(`${message.role}: ${message.content}`);
  }
}
