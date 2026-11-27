/**
 * Lab 37 Starter: resumable streaming agent server and front-end seam.
 * Complete the TODO sections to pass all checkpoints.
 */

export type StreamEventType =
  | "text-delta"
  | "tool-call"
  | "approval-required"
  | "tool-result"
  | "steering-injected"
  | "finish";

export interface StreamEvent {
  id: number;
  type: StreamEventType;
  payload: Record<string, unknown>;
  timestampMs: number;
}

export type SessionStatus = "ACTIVE" | "WAITING_APPROVAL" | "FINISHED";

export class AgentStreamSession {
  status: SessionStatus = "ACTIVE";
  pendingApprovalCallId: string | null = null;

  constructor(readonly sessionId: string) {}

  emit(
    _type: StreamEventType,
    _payload: Record<string, unknown>,
    _nowMs = 0,
  ): StreamEvent {
    // TODO: append an ordered event and update status on approval/finish.
    throw new Error("not implemented");
  }

  getEventsAfter(_cursor: number): StreamEvent[] {
    // TODO: replay events with id greater than the cursor.
    throw new Error("not implemented");
  }

  formatSse(_event: StreamEvent): string {
    // TODO: format an SSE frame with id, event and data lines.
    throw new Error("not implemented");
  }

  resolveApproval(
    _callId: string,
    _approved: boolean,
    _feedback?: string,
    _nowMs = 0,
  ): StreamEvent {
    // TODO: gate on a matching pending approval, then emit the tool result.
    throw new Error("not implemented");
  }

  injectSteering(_instruction: string, _nowMs = 0): StreamEvent {
    // TODO: emit a steering-injected event.
    throw new Error("not implemented");
  }
}

export interface CursorPage {
  events: StreamEvent[];
  nextCursor: number;
  dropped: number;
  truncated: boolean;
}

export class EventRingBuffer {
  evicted = 0;

  constructor(readonly capacity: number = 1000) {}

  publish(
    _type: StreamEventType,
    _payload: Record<string, unknown>,
    _nowMs = 0,
  ): StreamEvent {
    // TODO: append with a monotonic id and evict the oldest beyond capacity.
    throw new Error("not implemented");
  }

  latestCursor(): number {
    throw new Error("not implemented");
  }

  oldestId(): number {
    throw new Error("not implemented");
  }

  request(_cursor: number, _limit = 50): CursorPage {
    // TODO: page events after the cursor, reporting drops and truncation.
    throw new Error("not implemented");
  }

  static formatSse(_event: StreamEvent): string {
    throw new Error("not implemented");
  }
}

export class StreamServer {
  readonly buffer = new EventRingBuffer();

  publish(
    _type: StreamEventType,
    _payload: Record<string, unknown>,
    _nowMs = 0,
  ): StreamEvent {
    throw new Error("not implemented");
  }

  streamText(_chunks: string[], _nowMs = 0): void {
    throw new Error("not implemented");
  }

  getEvents(_cursor: number, _limit = 50): CursorPage {
    throw new Error("not implemented");
  }

  frames(_cursor: number, _limit = 50): string[] {
    throw new Error("not implemented");
  }
}

export interface ParsedFrame {
  id: number;
  type: StreamEventType;
  payload: Record<string, unknown>;
}

export function parseSse(_frame: string): ParsedFrame {
  // TODO: parse id/event/data lines from an SSE frame.
  throw new Error("not implemented");
}

export class StreamClient {
  lastCursor = 0;
  gapDetected = false;

  constructor(readonly server: StreamServer) {}

  pull(_limit = 50): ParsedFrame[] {
    // TODO: pull a cursor page, dedupe by id and detect gaps.
    throw new Error("not implemented");
  }

  messageText(): string {
    // TODO: reconstruct the message from ordered text-delta frames.
    throw new Error("not implemented");
  }

  frameCount(): number {
    throw new Error("not implemented");
  }
}
