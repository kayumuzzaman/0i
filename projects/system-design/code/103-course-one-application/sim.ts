// Course kernel file: keep identical in code/103-… to code/108-… (checked by test108.ts).
// A virtual clock for the shop. Nothing here waits for real time: events run in time order, and the
// same seed gives the same run, so a test can watch a whole evening of traffic in a few milliseconds.
import { HttpError } from "./contract.ts";
import { seeded } from "./random.ts";

export class SimRunaway extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SimRunaway";
  }
}

interface Scheduled {
  time: number;
  seq: number;
  fn: () => void;
}

const before = (a: Scheduled, b: Scheduled) => a.time < b.time || (a.time === b.time && a.seq < b.seq);

// lets every promise chain that is ready run to its next timer before the clock moves
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

export class Sim {
  readonly random: () => number;
  readonly maxEvents: number;
  #now = 0;
  #seq = 0;
  #ran = 0;
  #queue: Scheduled[] = [];

  constructor(seed: number, maxEvents = 1_000_000) {
    this.random = seeded(seed);
    this.maxEvents = maxEvents;
  }

  now(): number {
    return this.#now;
  }

  at(timeMs: number, fn: () => void): void {
    if (timeMs < this.#now) throw new RangeError(`cannot schedule at ${timeMs} ms: the clock is already at ${this.#now} ms`);
    this.#push({ time: timeMs, seq: this.#seq++, fn });
  }

  after(ms: number, fn: () => void): void {
    this.at(this.#now + Math.max(0, ms), fn);
  }

  sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.after(ms, resolve));
  }

  async run(untilMs = Infinity): Promise<void> {
    await settle();
    while (this.#queue.length > 0 && this.#queue[0]!.time <= untilMs) {
      const next = this.#pop();
      this.#ran += 1;
      if (this.#ran > this.maxEvents) throw new SimRunaway(`more than ${this.maxEvents.toLocaleString("en-US")} events by ${this.#now} ms`);
      this.#now = next.time;
      next.fn();
      await settle();
    }
    if (untilMs !== Infinity && untilMs > this.#now) this.#now = untilMs;
  }

  // a binary heap ordered by (time, seq)
  #push(item: Scheduled): void {
    const q = this.#queue;
    q.push(item);
    let i = q.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!before(q[i]!, q[parent]!)) break;
      [q[i], q[parent]] = [q[parent]!, q[i]!];
      i = parent;
    }
  }

  #pop(): Scheduled {
    const q = this.#queue;
    const top = q[0]!;
    const last = q.pop()!;
    if (q.length > 0) {
      q[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let best = i;
        if (l < q.length && before(q[l]!, q[best]!)) best = l;
        if (r < q.length && before(q[r]!, q[best]!)) best = r;
        if (best === i) break;
        [q[i], q[best]] = [q[best]!, q[i]!];
        i = best;
      }
    }
    return top;
  }
}

// One hop over the network to another service.
export interface Link {
  latencyMs: number | ((random: () => number) => number);
  lostRequest?: number; // probability: the handler never runs and the caller never hears back
  lostReply?: number; // probability: the handler runs, but the caller never hears back
  unavailable?: number; // probability: the caller gets a 503 after the latency, and the handler never runs
}

// The handler runs at now + latency; its result (or its error) is what the caller gets.
export function call<T>(sim: Sim, link: Link, handler: () => T | Promise<T>): Promise<T> {
  const latency = typeof link.latencyMs === "function" ? link.latencyMs(sim.random) : link.latencyMs;
  const lostRequest = link.lostRequest !== undefined && sim.random() < link.lostRequest;
  const unavailable = !lostRequest && link.unavailable !== undefined && sim.random() < link.unavailable;
  const lostReply = !lostRequest && !unavailable && link.lostReply !== undefined && sim.random() < link.lostReply;
  return new Promise<T>((resolve, reject) => {
    if (lostRequest) return;
    sim.after(latency, () => {
      if (unavailable) return reject(new HttpError(503, "service unavailable"));
      let result: Promise<T>;
      try {
        result = Promise.resolve(handler());
      } catch (e) {
        result = Promise.reject(e);
      }
      if (lostReply) {
        result.catch(() => {});
        return;
      }
      result.then(resolve, reject);
    });
  });
}

export type Release = () => void;

// "Threads": a fixed number of slots. A caller with no free slot waits, first come first served, with no limit.
export class Pool {
  readonly size: number;
  #inUse = 0;
  #waiters: ((release: Release) => void)[] = [];

  // The sim is part of the signature so a pool always belongs to one run; hand-offs need no timer.
  constructor(_sim: Sim, size: number) {
    this.size = size;
  }

  acquire(): Promise<Release> {
    if (this.#inUse < this.size) {
      this.#inUse += 1;
      return Promise.resolve(this.#releaser());
    }
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  inUse(): number {
    return this.#inUse;
  }

  waiting(): number {
    return this.#waiters.length;
  }

  // each release works once; the slot goes straight to the longest waiter, if there is one
  #releaser(): Release {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.#waiters.shift();
      if (next) next(this.#releaser());
      else this.#inUse -= 1;
    };
  }
}
