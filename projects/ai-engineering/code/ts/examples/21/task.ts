/**
 * Chapter 21 Example: durable task runner with a progress journal.
 *
 * A local journal gives AT-LEAST-ONCE delivery: if the process dies after the
 * side effect but before the checkpoint commit, the replay invokes the action
 * again. Exactly-once needs the downstream API to deduplicate on the key (an
 * Idempotency-Key header); an outbox alone can still send twice. This example passes the
 * key to a small downstream ledger that deduplicates, and says so plainly.
 */

export interface TaskStep {
  id: string;
  idempotencyKey: string;
  action: string;
  params: Record<string, unknown>;
}

export interface StepRecord {
  stepId: string;
  idempotencyKey: string;
  status: "completed" | "failed";
  output: string;
  timestamp: string;
}

export interface TaskJournal {
  taskId: string;
  status: "in_progress" | "completed" | "interrupted";
  completedKeys: Record<string, StepRecord>;
  stepHistory: StepRecord[];
}

export class DurableTaskRunner {
  private journal: TaskJournal;
  public executionCount: Record<string, number> = {};

  constructor(taskId: string, initialJournal?: TaskJournal) {
    this.journal = initialJournal ?? {
      taskId,
      status: "in_progress",
      completedKeys: {},
      stepHistory: [],
    };
  }

  public getJournal(): TaskJournal {
    return structuredClone(this.journal);
  }

  public async executeStep(
    step: TaskStep,
    actionFn: (
      params: Record<string, unknown>,
      key: string,
    ) => Promise<string> | string,
  ): Promise<StepRecord> {
    // A committed key is skipped locally. This is only a local optimisation:
    // it cannot cover the crash window between effect and checkpoint.
    const cached = this.journal.completedKeys[step.idempotencyKey];
    if (cached) {
      return cached;
    }

    this.executionCount[step.action] =
      (this.executionCount[step.action] || 0) + 1;
    // The key goes to the downstream system so IT can deduplicate.
    const output = await actionFn(step.params, step.idempotencyKey);

    const record: StepRecord = {
      stepId: step.id,
      idempotencyKey: step.idempotencyKey,
      status: "completed",
      output,
      timestamp: "2026-11-22T00:00:00Z", // deterministic timestamp for output parity
    };
    this.journal.completedKeys[step.idempotencyKey] = record;
    this.journal.stepHistory.push(record);
    return record;
  }
}

export async function runDurableWorkflow(): Promise<void> {
  const steps: TaskStep[] = [
    {
      id: "step_1",
      idempotencyKey: "idem_kestrel_triage_001",
      action: "fetch_incident_logs",
      params: { incidentId: "INC-842" },
    },
    {
      id: "step_2",
      idempotencyKey: "idem_kestrel_triage_002",
      action: "generate_remediation_plan",
      params: { incidentId: "INC-842", priority: "P1" },
    },
    {
      id: "step_3",
      idempotencyKey: "idem_kestrel_triage_003",
      action: "notify_oncall_engineer",
      params: { incidentId: "INC-842", channel: "slack" },
    },
  ];

  // Stand-in for a downstream API that honours the idempotency key.
  const downstreamLedger = new Map<string, string>();
  const downstream = (key: string, message: string): string => {
    const seen = downstreamLedger.get(key);
    if (seen) {
      return `${seen} (downstream duplicate suppressed)`;
    }
    downstreamLedger.set(key, message);
    return message;
  };

  console.log("=== Phase 1: Initial Execution (Interrupted after Step 2) ===");
  const runner1 = new DurableTaskRunner("task_inc_842");

  await runner1.executeStep(
    steps[0],
    (p) => `Fetched 14 error logs for ${String(p.incidentId)}`,
  );
  console.log(
    `Executed: ${steps[0].action} (Total calls: ${runner1.executionCount[steps[0].action]})`,
  );

  await runner1.executeStep(
    steps[1],
    (p) => `Generated P1 runbook for ${String(p.incidentId)}`,
  );
  console.log(
    `Executed: ${steps[1].action} (Total calls: ${runner1.executionCount[steps[1].action]})`,
  );

  // A crash here commits neither Step 3's journal entry nor a downstream call;
  // a crash AFTER its side effect but BEFORE the commit would replay it.
  console.log("SIMULATED CRASH / WORKER SHUTDOWN");
  const savedJournal = runner1.getJournal();
  savedJournal.status = "interrupted";

  console.log("\n=== Phase 2: Resume from Journal ===");
  const runner2 = new DurableTaskRunner("task_inc_842", savedJournal);

  for (const step of steps) {
    const res = await runner2.executeStep(step, (p, key) => {
      if (p.channel) {
        return downstream(
          key,
          `Dispatched alert to ${String(p.channel)} for ${String(p.incidentId)}`,
        );
      }
      return `Recomputed ${String(p.incidentId)}`;
    });
    console.log(`Step ${step.id} (${step.action}): ${res.output}`);
  }

  // Demonstrate the crash window: the same key re-sent downstream after a replay.
  const replay = downstream(
    "idem_kestrel_triage_003",
    "Dispatched alert to slack for INC-842",
  );
  console.log(`Replayed downstream call: ${replay}`);

  console.log("\n=== Execution Summary ===");
  console.log(
    `Total notifications dispatched: ${runner2.executionCount.notify_oncall_engineer || 0}`,
  );
  console.log(
    "Delivery is at-least-once locally; exactly-once requires downstream dedupe on the key.",
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runDurableWorkflow().catch(console.error);
}
