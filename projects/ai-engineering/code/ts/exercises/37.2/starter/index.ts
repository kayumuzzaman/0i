/**
 * Exercise 37.2 Starter: Resumable Stream Buffer with Cursor Tracking & Replay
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
  append(
    _turnId: string,
    _eventId: number,
    _type: string,
    _payload: Record<string, unknown>,
    _timestampMs: number = 0,
  ): BufferedStreamEvent {
    // TODO: Append event to buffer
    return {
      turnId: "",
      eventId: 0,
      type: "",
      payload: {},
      timestampMs: 0,
    };
  }

  replay(_turnId: string, _afterEventId: number): BufferedStreamEvent[] {
    // TODO: Return events matching turnId with eventId > afterEventId
    return [];
  }

  prune(_maxAgeMs: number, _nowMs: number): number {
    // TODO: Remove events older than (nowMs - maxAgeMs) and return pruned count
    return 0;
  }

  getTurnSummary(_turnId: string): TurnSummary | null {
    // TODO: Return count and id bounds for turn
    return null;
  }
}
