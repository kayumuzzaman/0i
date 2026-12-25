/**
 * Chapter 39 Example: Lore ReAct Agent & Idempotent Actions
 * Demonstrates tool calls, dry runs, an approval gate and an idempotency store.
 *
 * A tool with requiresApproval runs only after approve() was called for the same
 * tool and the same arguments, and one approval allows one run. Lab 39 adds what a
 * service needs: call ids, a rejection, and a claim on the key before the action.
 */

export interface ToolDefinition {
  name: string;
  description: string;
  requiresApproval: boolean;
  /** A dry run needs no approval, so with isDryRun it must change nothing. */
  execute: (args: Record<string, unknown>, isDryRun?: boolean) => string;
}

/** The tool and its arguments as one string; the order of the keys is ignored. */
function payloadOf(toolName: string, args: Record<string, unknown>): string {
  const sortKeys = (_: string, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort())
      : value;
  return JSON.stringify([toolName, args], sortKeys);
}

export class LoreAgent {
  private tools = new Map<string, ToolDefinition>();
  private approvals = new Set<string>();
  private idempotencyStore = new Map<
    string,
    { payload: string; result: string }
  >();

  registerTool(tool: ToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  /** For the operator's side of the service. Never offer it to the model as a tool. */
  approve(toolName: string, args: Record<string, unknown>): void {
    this.approvals.add(payloadOf(toolName, args));
  }

  /** `executed` is false for a dry run and for a refused call. */
  executeAction(
    toolName: string,
    args: Record<string, unknown>,
    idempotencyKey?: string,
    dryRun = false,
  ): { executed: boolean; result: string; fromCache: boolean } {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new Error(`Tool not found: ${toolName}`);
    }
    if (dryRun) {
      const preview = tool.execute(args, true);
      return { executed: false, result: preview, fromCache: false };
    }

    const payload = payloadOf(toolName, args);
    const stored = idempotencyKey
      ? this.idempotencyStore.get(idempotencyKey)
      : undefined;
    if (stored) {
      if (stored.payload !== payload) {
        throw new Error("Idempotency key was used with a different payload");
      }
      return { executed: true, result: stored.result, fromCache: true };
    }

    // delete() is false when nobody approved this payload. It also uses the approval up.
    if (tool.requiresApproval && !this.approvals.delete(payload)) {
      const refusal = `[REFUSED] ${toolName} needs an operator's approval for these arguments`;
      return { executed: false, result: refusal, fromCache: false };
    }

    const result = tool.execute(args, false);
    if (idempotencyKey) {
      this.idempotencyStore.set(idempotencyKey, { payload, result });
    }

    return { executed: true, result, fromCache: false };
  }
}

export function runDemo(): void {
  const agent = new LoreAgent();
  let serverRestartCounter = 0;

  agent.registerTool({
    name: "query_metrics",
    description: "Query service latency metrics",
    requiresApproval: false,
    execute: (args) =>
      `P99 latency for ${args.service} is 1450ms (Threshold: 500ms)`,
  });

  agent.registerTool({
    name: "restart_service",
    description: "Restart Kubernetes service pods",
    requiresApproval: true,
    execute: (args, dryRun) => {
      if (dryRun) {
        return `[DRY-RUN] Would restart pods in deployment '${args.deployment}' (No mutation)`;
      }
      serverRestartCounter++;
      return `[EXECUTED] Restarted deployment '${args.deployment}' (Exec count: ${serverRestartCounter})`;
    },
  });

  console.log(
    "=== Lore Chapter 39: ReAct Agent & Idempotent Tool Execution ===",
  );
  console.log("Turn Goal: Mitigate latency alert on 'auth-service'\n");

  // Step 1: Read tool
  console.log("[Step 1] Thought: Checking current metrics to diagnose issue.");
  const step1 = agent.executeAction("query_metrics", {
    service: "auth-service",
  });
  console.log(`         Action: query_metrics(service='auth-service')`);
  console.log(`         Observation: ${step1.result}\n`);

  // Step 2: Dry run
  console.log(
    "[Step 2] Thought: Latency high. Simulating mitigation with dry run.",
  );
  const step2 = agent.executeAction(
    "restart_service",
    { deployment: "auth-deployment" },
    undefined,
    true,
  );
  console.log(
    `         Action: restart_service(deployment='auth-deployment', dryRun=true)`,
  );
  console.log(`         Observation: ${step2.result}\n`);

  // Step 3: The real call is refused, because nobody has approved it
  console.log("[Step 3] Thought: The dry run looks right. Restarting now.");
  const key = "req_restart_auth_20261123";
  const step3 = agent.executeAction(
    "restart_service",
    { deployment: "auth-deployment" },
    key,
    false,
  );
  console.log(
    `         Action: restart_service(deployment='auth-deployment', key='${key}')`,
  );
  console.log(
    `         Observation: ${step3.result} (Executed: ${step3.executed})\n`,
  );

  // Step 4: The operator approves this exact call, and the agent runs it
  console.log("[Step 4] Thought: Operator approved the call. Running it.");
  agent.approve("restart_service", { deployment: "auth-deployment" });
  const step4 = agent.executeAction(
    "restart_service",
    { deployment: "auth-deployment" },
    key,
    false,
  );
  console.log(
    `         Action: restart_service(deployment='auth-deployment', key='${key}')`,
  );
  console.log(
    `         Observation: ${step4.result} (Cached: ${step4.fromCache})\n`,
  );

  // Step 5: Retried request with same idempotency key
  console.log(
    "[Step 5] Thought: Network glitch triggered client retry with same key.",
  );
  const step5 = agent.executeAction(
    "restart_service",
    { deployment: "auth-deployment" },
    key,
    false,
  );
  console.log(
    `         Action: restart_service(deployment='auth-deployment', key='${key}')`,
  );
  console.log(
    `         Observation: ${step5.result} (Cached: ${step5.fromCache})\n`,
  );

  console.log(
    `Status: Turn completed. Side-effect executed exactly ${serverRestartCounter} time.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
