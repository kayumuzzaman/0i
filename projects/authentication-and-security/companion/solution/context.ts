// Everything a handler needs, passed explicitly so that tests can swap the clock, the database and the outbox.
import type { DatabaseSync } from 'node:sqlite';

export interface Clock { now(): number }
export const systemClock: Clock = { now: () => Date.now() };

/** A clock that only moves when a test moves it. */
export function fakeClock(start = Date.UTC(2026, 11, 27, 9, 0, 0)): Clock & { tick(ms: number): void } {
  let t = start;
  return { now: () => t, tick: (ms: number) => { t += ms; } };
}

export interface Ctx {
  db: DatabaseSync;
  clock: Clock;
  /** Emails are appended here as JSON lines instead of being sent. */
  outboxPath: string;
  /** The app's own origin, for example http://localhost:3000. Links in emails and CSRF checks use it. */
  origin: string;
  /** WebAuthn relying party ID: the app's host name. */
  rpId: string;
}
