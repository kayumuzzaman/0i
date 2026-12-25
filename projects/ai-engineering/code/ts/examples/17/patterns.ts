/**
 * Chapter 17 example: workflow patterns driven by recorded model calls.
 *
 * Each pattern sends a real request to a typed provider seam
 * (`shared/agents.MockAgentProvider`) and parses the next recorded response.
 * There are no keyword rules in the control flow. The recording is played in
 * order and does not look at the request, so another request gets the same
 * answer. The fixtures stand in for a model, so nothing goes online.
 *
 * Run it with `pnpm exec tsx examples/17/patterns.ts`. The output is recorded in
 * `patterns.txt`, matching the Python twin byte for byte.
 */

import {
  type AgentMessage,
  MockAgentProvider,
} from "../../shared/agents/index.ts";

/** A thin recording wrapper around the shared deterministic provider. */
export class RecordedWorkflowProvider {
  public readonly calls: AgentMessage[][] = [];
  private readonly provider: MockAgentProvider;

  constructor(turns: AgentMessage[]) {
    this.provider = new MockAgentProvider(turns);
  }

  async next(history: AgentMessage[]): Promise<AgentMessage> {
    this.calls.push([...history]);
    return this.provider.generateNext(history);
  }
}

interface IncidentInput {
  id: string;
  title: string;
  rawText: string;
}
interface TicketInput {
  id: string;
  message: string;
}

/** Recorded model turns for each pattern. */
export const CHAIN_TURNS: AgentMessage[] = [
  {
    role: "assistant",
    content: JSON.stringify({ service: "auth-service", severity: "SEV1" }),
  },
  {
    role: "assistant",
    content: JSON.stringify({
      immediateAction: "Drain affected pods and verify token signing keys.",
      escalationTeam: "Security & Identity",
      estimatedTtrMinutes: 15,
    }),
  },
];

export const ROUTING_TURNS: AgentMessage[] = [
  { role: "assistant", content: JSON.stringify({ category: "billing" }) },
  { role: "assistant", content: JSON.stringify({ category: "access" }) },
  { role: "assistant", content: JSON.stringify({ category: "technical" }) },
];

const INITIAL_DRAFT =
  "The DB crashed during traffic spike. Engineers are working on it.";
const TIMELINE =
  "\nTimeline: 14:00 UTC - Alerts triggered; 14:20 UTC - Mitigated.";
const ACTIONS =
  "\nAction Items: Enforce connection limits and add auto-remediation.";
const EVAL_FEEDBACK =
  "Missing explicit incident timeline with UTC timestamps.; Missing preventative action items or next steps.";

export const EVAL_TURNS: AgentMessage[] = [
  { role: "assistant", content: JSON.stringify(INITIAL_DRAFT) },
  {
    role: "assistant",
    content: JSON.stringify({
      score: 50,
      passed: false,
      feedback: EVAL_FEEDBACK,
    }),
  },
  {
    role: "assistant",
    content: JSON.stringify(INITIAL_DRAFT + TIMELINE + ACTIONS),
  },
  {
    role: "assistant",
    content: JSON.stringify({ score: 100, passed: true, feedback: "" }),
  },
];

function parseRecorded<T>(message: AgentMessage, calledFor: string): T {
  try {
    return JSON.parse(message.content) as T;
  } catch {
    throw new Error(`Unparseable recorded model response for ${calledFor}`);
  }
}

export async function runIncidentChain(
  input: IncidentInput,
  provider: RecordedWorkflowProvider,
) {
  const first = await provider.next([
    { role: "user", content: `${input.title} ${input.rawText}` },
  ]);
  const details = parseRecorded<{ service: string; severity: string }>(
    first,
    "incident extraction",
  );

  const second = await provider.next([
    { role: "user", content: `${input.title} ${input.rawText}` },
    first,
  ]);
  const plan = parseRecorded<{
    immediateAction: string;
    escalationTeam: string;
    estimatedTtrMinutes: number;
  }>(second, "mitigation planning");

  return { id: input.id, ...details, ...plan };
}

/** Domain handlers format the recorded category; they do not classify. */
function handlerFor(category: string): string {
  if (category === "billing") return "BillingHandler";
  if (category === "access") return "AccessHandler";
  return "TechnicalHandler";
}

export async function routeTicket(
  ticket: TicketInput,
  provider: RecordedWorkflowProvider,
) {
  const response = await provider.next([
    { role: "user", content: ticket.message },
  ]);
  const { category } = parseRecorded<{ category: string }>(
    response,
    "ticket routing",
  );
  return { route: category, handler: handlerFor(category) };
}

export async function runEvaluatorOptimizerDemo(
  provider: RecordedWorkflowProvider,
) {
  const draftResponse = await provider.next([
    { role: "user", content: "Draft an incident update." },
  ]);
  let draft = parseRecorded<string>(draftResponse, "initial draft");
  const steps: Array<{
    iteration: number;
    score: number;
    passed: boolean;
    feedback: string;
  }> = [];

  for (let i = 1; i <= 3; i += 1) {
    const evaluationResponse = await provider.next([
      { role: "user", content: `Evaluate this draft:\n${draft}` },
    ]);
    const evaluation = parseRecorded<{
      score: number;
      passed: boolean;
      feedback: string;
    }>(evaluationResponse, "evaluation");
    steps.push({
      iteration: i,
      score: evaluation.score,
      passed: evaluation.passed,
      feedback: evaluation.feedback,
    });
    if (evaluation.passed) break;

    const improvedResponse = await provider.next([
      {
        role: "user",
        content: `Improve this draft:\n${draft}\nFeedback: ${evaluation.feedback}`,
      },
    ]);
    draft = parseRecorded<string>(improvedResponse, "optimized draft");
  }
  return steps;
}

export async function main(): Promise<void> {
  const provider = new RecordedWorkflowProvider([
    ...CHAIN_TURNS,
    ...ROUTING_TURNS,
    ...EVAL_TURNS,
  ]);

  console.log("1. Prompt Chaining: Incident Intake");
  console.log("------------------------------------");
  const chain = await runIncidentChain(
    {
      id: "KES-INC-404",
      title: "Auth token verification failure outage",
      rawText: "Users cannot authenticate against Kestrel identity cluster.",
    },
    provider,
  );
  console.log(`Incident: ${chain.id}`);
  console.log(`Extracted Service: ${chain.service}`);
  console.log(`Assigned Severity: ${chain.severity}`);
  console.log(`Mitigation Action: ${chain.immediateAction}`);
  console.log(
    `Escalation Team: ${chain.escalationTeam} (TTR: ${chain.estimatedTtrMinutes}m)`,
  );
  console.log();

  console.log("2. Routing: Dynamic Dispatch");
  console.log("----------------------------");
  const tickets: TicketInput[] = [
    { id: "TCK-881", message: "Need refund for duplicate invoice charge" },
    { id: "TCK-882", message: "Cannot access Kestrel document permissions" },
    { id: "TCK-883", message: "API returning 500 internal server error" },
  ];
  for (const ticket of tickets) {
    const result = await routeTicket(ticket, provider);
    console.log(
      `Ticket: ${ticket.id} -> Route: ${result.route} (handled by ${result.handler})`,
    );
  }
  console.log();

  console.log("3. Evaluator-Optimizer: Self-Correction Loop");
  console.log("--------------------------------------------");
  const steps = await runEvaluatorOptimizerDemo(provider);
  for (const step of steps) {
    console.log(
      `Iteration ${step.iteration}: Score ${step.score}/100 (Pass: ${step.passed})`,
    );
    if (step.feedback) console.log(`  Feedback: ${step.feedback}`);
  }
  const last = steps[steps.length - 1];
  if (last?.passed) console.log(`  Converged in ${steps.length} iterations.`);
}

if (process.argv[1]?.endsWith("patterns.ts")) {
  await main();
}
