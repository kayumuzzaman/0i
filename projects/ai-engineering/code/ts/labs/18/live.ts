/**
 * Lab 18, one ReAct run: offline, or against a local model.
 *
 *   pnpm exec tsx labs/18/live.ts               # your starter, offline
 *   pnpm exec tsx labs/18/live.ts --solution    # the reference code, offline
 *   LIVE=1 pnpm exec tsx labs/18/live.ts --solution   # a local model drives the loop
 *
 * Offline, the agent replays a recorded three-turn script (look the order up,
 * work out the fee, answer). With `LIVE=1` the same `ReActAgent` talks to a local
 * model through the Responses seam of `shared/live`: the model plans, picks the
 * tools, reads the observations and decides when to stop, and the budget counts
 * the tokens the server reports. Watch the step count and the cycle detector: a
 * small model that calls the same tool again and again is the failure the lab's
 * counters exist for.
 */
import {
  type AgentMessage,
  MockAgentProvider,
  type ToolDefinition,
  ToolRegistry,
} from "../../shared/agents/index.ts";
import {
  isLive,
  LiveResponsesSeam,
  liveConfig,
  liveProvider,
} from "../../shared/live/index.ts";
import type * as Solution from "./solution/agent.ts";

const args = process.argv.slice(2);
const useSolution = args.includes("--solution");
if (args.some((a) => a !== "--solution")) {
  console.error("usage: live.ts [--solution]");
  process.exit(2);
}
const lab: typeof Solution = await import(
  useSolution ? "./solution/agent.ts" : "./starter/agent.ts"
);

const lookupOrder: ToolDefinition<{ orderId: string }> = {
  name: "lookup_order",
  description: "Look up order status and total by ID",
  parameters: {
    type: "object",
    properties: { orderId: { type: "string" } },
    required: ["orderId"],
  },
  execute: ({ orderId }) =>
    orderId === "ORD-901"
      ? { orderId: "ORD-901", status: "returned", total: 250 }
      : { error: `Order ${orderId} not found` },
};
const calculateDiscount: ToolDefinition<{ amount: number; rate: number }> = {
  name: "calculate_discount",
  description: "Calculate refund amount given amount and discount rate",
  parameters: {
    type: "object",
    properties: { amount: { type: "number" }, rate: { type: "number" } },
    required: ["amount", "rate"],
  },
  execute: ({ amount, rate }) => ({
    amount,
    rate,
    discount: amount * rate,
    net: amount * (1 - rate),
  }),
};
const tools = new ToolRegistry()
  .register(lookupOrder)
  .register(calculateDiscount);

/** The recorded script the offline run replays (EXAMPLE data, written by hand). */
const RECORDED: AgentMessage[] = [
  {
    role: "assistant",
    content: "I need to check the order status first.",
    thinking: "Look up order ORD-901.",
    toolCalls: [
      { id: "call_1", name: "lookup_order", arguments: { orderId: "ORD-901" } },
    ],
  },
  {
    role: "assistant",
    content: "The order total is $250. Now I calculate the 20% restocking fee.",
    thinking: "Net refund for $250 at rate 0.20.",
    toolCalls: [
      {
        id: "call_2",
        name: "calculate_discount",
        arguments: { amount: 250, rate: 0.2 },
      },
    ],
  },
  {
    role: "assistant",
    content:
      "Order ORD-901 is eligible for refund. The 20% restocking fee is $50, resulting in a net refund of $200.",
  },
];

const live = liveProvider();
const config = liveConfig();
console.log(
  isLive()
    ? `live: ${config.model} at ${config.baseUrl}`
    : "offline: recorded script",
);
const agent = new lab.ReActAgent({
  tools,
  provider: live
    ? (new LiveResponsesSeam(
        live,
      ) as unknown as Solution.AgentOptions["provider"])
    : new MockAgentProvider(RECORDED),
  maxSteps: 6,
  detectCycles: true,
});
const result = await agent.run(
  "Calculate the refund for ORD-901 with a 20% fee.",
);
for (const step of result.steps) {
  const calls = (step.toolCalls ?? [])
    .map(
      (c) =>
        `${c.name} ${typeof c.arguments === "string" ? c.arguments : JSON.stringify(c.arguments)}`,
    )
    .join("; ");
  console.log(
    `step ${step.step}: ${calls || `answer: ${step.finalAnswer ?? ""}`}`,
  );
}
console.log(`status: ${result.status}`);
console.log(
  `tokens: ${result.budget.totalTokens} (${result.budget.inputTokens} in, ${result.budget.outputTokens} out)`,
);
