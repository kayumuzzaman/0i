// Step 14, competing consumers. Several workers take messages from one queue; a taken message is
// hidden until it is acknowledged, so a crash makes it reappear. That gives a drain time that
// scales with the workers, but also reordering, duplicates from a slow worker past its visibility
// timeout, and a need to cap the number of workers.
import { Sim } from "./sim.ts";

export interface WorkItem { id: string; type: string; order?: string; product?: string }

interface Entry {
  item: WorkItem;
  group?: string;
  state: "ready" | "hidden";
  token: number;
  deliveries: number;
}

export interface Lease { item: WorkItem; token: number }

export class WorkQueue {
  readonly sim: Sim;
  #entries: Entry[] = [];
  #token = 0;
  #sent = 0;
  #acked = 0;
  #redeliveries = 0;
  #drainedAt = 0;

  constructor(sim: Sim) {
    this.sim = sim;
  }

  sent(): number { return this.#sent; }
  acked(): number { return this.#acked; }
  redeliveries(): number { return this.#redeliveries; }
  depth(): number { return this.#entries.filter((e) => e.state === "ready").length; }
  hidden(): number { return this.#entries.filter((e) => e.state === "hidden").length; }
  drainedAtMs(): number { return this.#drainedAt; }

  send(m: WorkItem, groupKey?: string): void {
    this.#entries.push({ item: m, group: groupKey, state: "ready", token: 0, deliveries: 0 });
    this.#sent += 1;
  }

  // Ready messages are taken in arrival order. A group with a message in flight is locked, so the
  // next message for that order cannot overtake it.
  receive(visibilityMs: number, worker = "w"): Lease | null {
    void worker;
    const locked = new Set(this.#entries.filter((e) => e.state === "hidden" && e.group !== undefined).map((e) => e.group));
    const entry = this.#entries.find((e) => e.state === "ready" && (e.group === undefined || !locked.has(e.group)));
    if (!entry) return null;
    entry.state = "hidden";
    entry.token = ++this.#token;
    entry.deliveries += 1;
    const token = entry.token;
    this.sim.after(visibilityMs, () => {
      if (this.#entries.includes(entry) && entry.state === "hidden" && entry.token === token) {
        entry.state = "ready";
        this.#redeliveries += 1;
      }
    });
    return { item: entry.item, token };
  }

  // A stale acknowledgement from a worker whose lease already expired changes nothing.
  ack(id: string, token: number): void {
    const i = this.#entries.findIndex((e) => e.item.id === id && e.state === "hidden" && e.token === token);
    if (i < 0) return;
    this.#entries.splice(i, 1);
    this.#acked += 1;
    if (this.#acked === this.#sent && this.#drainedAt === 0) this.#drainedAt = this.sim.now();
  }
}

export interface Worker { id: string }

export interface DrainOptions {
  queue: WorkQueue;
  visibilityMs: number;
  processMs?: number;
  sim: Sim;
  handler?: (m: WorkItem, worker: string) => void | Promise<void>;
  onProcess?: (m: WorkItem, worker: string, atMs: number) => void;
  crashOn?: string; // a worker abandons this message without acknowledging it
  slowWorker?: string; // this worker takes longer than the visibility timeout
  slowMs?: number;
  scaleByDepth?: boolean;
  scaleThreshold?: number;
  maxWorkers?: number;
}

export interface DrainResult {
  drainedAtMs: number;
  processed: number;
  duplicates: number;
  peakWorkers: number;
  lost: number;
}

export function drain(workers: Worker[], opts: DrainOptions): Promise<DrainResult> {
  const { queue, sim } = opts;
  const visibility = opts.visibilityMs;
  let processed = 0, active = 0, peakWorkers = 0;
  const crashed = new Set<string>();
  let started = opts.scaleByDepth ? 1 : workers.length;
  const all = async (): Promise<DrainResult> => {
    const work = async (worker: Worker): Promise<void> => {
      active += 1;
      peakWorkers = Math.max(peakWorkers, active);
      for (;;) {
        const lease = queue.receive(visibility, worker.id);
        if (!lease) {
          if (queue.hidden() === 0) break;
          await sim.sleep(1); // poll briefly for a hidden message to reappear
          continue;
        }
        const isSlow = worker.id === opts.slowWorker;
        const ms = isSlow ? (opts.slowMs ?? visibility * 4) : (opts.processMs ?? 0);
        try {
          if (ms > 0) await sim.sleep(ms);
          if (opts.crashOn === lease.item.id && !crashed.has(lease.item.id)) {
            crashed.add(lease.item.id);
            throw new Error(`worker ${worker.id} crashed`);
          }
          await opts.handler?.(lease.item, worker.id);
          opts.onProcess?.(lease.item, worker.id, sim.now());
          queue.ack(lease.item.id, lease.token);
          processed += 1;
        } catch {
          // no ack: the visibility timer will make the message available again
        }
      }
      active -= 1;
    };

    const running: Promise<void>[] = [];
    const start = (i: number) => { running.push(work(workers[i]!)); };
    for (let k = 0; k < started; k += 1) start(k);

    if (opts.scaleByDepth) {
      const limit = Math.min(workers.length, opts.maxWorkers ?? workers.length);
      const tick = () => {
        if (queue.depth() >= (opts.scaleThreshold ?? 2) && started < limit) {
          start(started);
          started += 1;
        }
        if (queue.sent() > queue.acked()) sim.after(Math.max(1, opts.processMs ?? 10), tick);
      };
      sim.after(Math.max(1, opts.processMs ?? 10), tick);
    }

    await Promise.all(running);
    return {
      drainedAtMs: queue.drainedAtMs(), processed,
      duplicates: queue.redeliveries(), peakWorkers,
      lost: queue.sent() - queue.acked(),
    };
  };
  return all();
}
