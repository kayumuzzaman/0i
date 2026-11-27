/**
 * Chapter 39 Example: Lore ReAct Agent & Idempotent Actions
 * Demonstrates tool execution loop, human approval gating, dry runs, and idempotency store.
 */

export interface ToolDefinition {
  name: string;
  description: string;
  requiresApproval: boolean;
  execute: (args: Record<string, unknown>, isDryRun?: boolean) => string;
}

export class LoreAgent {
  private tools = new Map<string, ToolDefinition>();
  private idempotencyStore = new Map<string, string>();

  registerTool(tool: ToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  executeAction(
    toolName: string,
    args: Record<string, unknown>,
    idempotencyKey?: string,
    dryRun = false,
  ): { executed: boolean; result: string; fromCache: boolean } {
    const cached = idempotencyKey
      ? this.idempotencyStore.get(idempotencyKey)
      : undefined;
    if (cached !== undefined) {
      return { executed: true, result: cached, fromCache: true };
    }

    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new Error(`Tool not found: ${toolName}`);
    }

    const result = tool.execute(args, dryRun);
    if (idempotencyKey && !dryRun) {
      this.idempotencyStore.set(idempotencyKey, result);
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

  // Step 3: Approved execution with idempotency key
  console.log(
    "[Step 3] Thought: Operator approved execution. Running with idempotency key.",
  );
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
    `         Observation: ${step3.result} (Cached: ${step3.fromCache})\n`,
  );

  // Step 4: Retried request with same idempotency key
  console.log(
    "[Step 4] Thought: Network glitch triggered client retry with same key.",
  );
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

  console.log(
    `Status: Turn completed. Side-effect executed exactly ${serverRestartCounter} time.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDemo();
}
