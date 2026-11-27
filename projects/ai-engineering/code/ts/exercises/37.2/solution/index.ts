/**
 * Exercise 37.2 Solution: Resumable Stream Buffer with Cursor Tracking & Replay
 */

export interface BufferedStreamEvent {
  turnId: string;
  eventId: number;
  type: string;
  payload: Record<string, unknown>;
  timestampMs: number;
}

export interface TurnSummary {
  eventCount: number;
  firstEventId: number;
  lastEventId: number;
}

export class ResumableStreamBuffer {
  private events: BufferedStreamEvent[] = [];

  append(
    turnId: string,
    eventId: number,
    type: string,
    payload: Record<string, unknown>,
    timestampMs: number = 0,
  ): BufferedStreamEvent {
    const item: BufferedStreamEvent = {
      turnId,
      eventId,
      type,
      payload,
      timestampMs,
    };
    this.events.push(item);
    return item;
  }

  replay(turnId: string, afterEventId: number): BufferedStreamEvent[] {
    return this.events.filter(
      (e) => e.turnId === turnId && e.eventId > afterEventId,
    );
  }

  prune(maxAgeMs: number, nowMs: number): number {
    const cutoff = nowMs - maxAgeMs;
    const initialLen = this.events.length;
    this.events = this.events.filter((e) => e.timestampMs >= cutoff);
    return initialLen - this.events.length;
  }

  getTurnSummary(turnId: string): TurnSummary | null {
    const turnEvents = this.events.filter((e) => e.turnId === turnId);
    if (turnEvents.length === 0) return null;

    return {
      eventCount: turnEvents.length,
      firstEventId: turnEvents[0].eventId,
      lastEventId: turnEvents[turnEvents.length - 1].eventId,
    };
  }
}
