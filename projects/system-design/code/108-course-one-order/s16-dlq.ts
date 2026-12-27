// Step 16, poison messages and a dead-letter queue. One old phone sends a product ID the shop no
// longer sells. Without a cap every worker keeps failing on it and the messages behind it wait.
// Cap deliveries, move the failure to a dead-letter queue with its error and attempt count, alert on
// the depth, then let a person fix the data and replay. A broken ID is not a transient timeout.
import { Sim } from "./sim.ts";

export const MAIN_QUEUE_RETENTION_DAYS = 1;
export const DLQ_RETENTION_DAYS = 7;
export const PROCESSED_ID_RETENTION_DAYS = 14;

export class NonRetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableError";
  }
}

export interface WorkItem { id: string; type: string; order?: string; product?: string }

export class FifoQueue {
  #items: WorkItem[] = [];
  send(m: WorkItem): void { this.#items.push(m); }
  depth(): number { return this.#items.length; }
  receive(): WorkItem | undefined { return this.#items.shift(); }
  requeue(m: WorkItem): void { this.#items.unshift(m); }
}

export interface DlqEntry { message: WorkItem; error: string; attempts: number; at: number }

export class Dlq {
  readonly entries: DlqEntry[] = [];
  depth(): number { return this.entries.length; }
  isAlerting(): boolean { return this.entries.length > 0; }
  remove(id: string): void {
    const i = this.entries.findIndex((e) => e.message.id === id);
    if (i >= 0) this.entries.splice(i, 1);
  }
}

export interface ConsumeOptions {
  maxDeliveries: number;
  dlq: Dlq;
  sim: Sim;
  backoffMs?: number;
  // No-cap demonstration only: after this many redeliveries of the head message, defer it to the
  // back so the message behind it can be seen. This bounds the break without adding a real cap.
  maxLoops?: number;
  onAlert?: (depth: number) => void;
  onProcess?: (m: WorkItem, atMs: number) => void;
}

export interface ConsumeResult { processed: number; retries: number; deadLettered: number }

export async function consumeWithDlq(
  queue: FifoQueue,
  handler: (m: WorkItem) => void | Promise<void>,
  opts: ConsumeOptions,
): Promise<ConsumeResult> {
  const attempts = new Map<string, number>();
  let processed = 0, retries = 0, deadLettered = 0, loops = 0;
  const backoff = opts.backoffMs ?? 0;
  while (queue.depth() > 0) {
    if (opts.maxLoops !== undefined && loops >= opts.maxLoops) break;
    loops += 1;
    const m = queue.receive()!;
    try {
      await handler(m);
      opts.onProcess?.(m, opts.sim.now());
      processed += 1;
    } catch (e) {
      const n = (attempts.get(m.id) ?? 0) + 1;
      attempts.set(m.id, n);
      const nonRetryable = e instanceof NonRetryableError;
      if (nonRetryable || n >= opts.maxDeliveries) {
        const before = opts.dlq.depth();
        opts.dlq.entries.push({ message: m, error: e instanceof Error ? e.message : String(e), attempts: n, at: opts.sim.now() });
        deadLettered += 1;
        if (before === 0) opts.onAlert?.(opts.dlq.depth());
      } else {
        retries += 1;
        // A poison message with no cap is redelivered at the head, so the messages behind it wait.
        // Once the demonstration's redelivery budget is spent, defer it so the delay is visible.
        if (opts.maxLoops !== undefined && n >= opts.maxLoops - 1) queue.send(m);
        else queue.requeue(m); // stay in front of the messages behind it
        if (backoff > 0) await opts.sim.sleep(backoff);
      }
    }
  }
  return { processed, retries, deadLettered };
}

export interface ReplayOptions {
  handler: (m: WorkItem) => void | Promise<void>;
  nowMs: number;
  fix?: (m: WorkItem) => WorkItem;
  processedIds?: Set<string>; // a newer event for the same order was already handled
  onFlag?: (m: WorkItem, reason: string) => void;
}

// Replay is a person's action, not an automatic retry. Stale work is flagged rather than applied,
// because applying it now would undo a newer event for the same order.
export async function replay(dlq: Dlq, opts: ReplayOptions): Promise<{ applied: number; flagged: number }> {
  let applied = 0, flagged = 0;
  for (const entry of [...dlq.entries]) {
    const key = `${entry.message.order ?? ""}:${entry.message.type}`;
    if (opts.processedIds?.has(key)) {
      opts.onFlag?.(entry.message, `newer event for ${entry.message.order ?? ""} already processed`);
      flagged += 1;
      continue;
    }
    const fixed = opts.fix ? opts.fix(entry.message) : entry.message;
    await opts.handler(fixed); // handled here, so it does not go back on the main queue as well
    dlq.remove(entry.message.id);
    applied += 1;
  }
  return { applied, flagged };
}
