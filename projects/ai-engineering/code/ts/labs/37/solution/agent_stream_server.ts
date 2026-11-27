/**
 * Lab 37 Solution: resumable streaming agent server and front-end seam.
 *
 * A bounded event ring, cursor-based replay, real SSE framing and a client
 * that reconstructs streamed messages are implemented locally in both
 * directions. The page documents the remaining boundary: a hosted React UI,
 * Postgres-backed buffer and Slack/Teams channel adapters are external seams
 * a production build plugs in; the protocol logic here is not a mock.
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
  private events: StreamEvent[] = [];
  private nextEventId = 1;

  constructor(readonly sessionId: string) {}

  emit(
    type: StreamEventType,
    payload: Record<string, unknown>,
    nowMs = 0,
  ): StreamEvent {
    const event = { id: this.nextEventId++, type, payload, timestampMs: nowMs };
    this.events.push(event);
    if (type === "approval-required") {
      this.status = "WAITING_APPROVAL";
      this.pendingApprovalCallId = (payload.callId as string) ?? null;
    } else if (type === "finish") {
      this.status = "FINISHED";
    }
    return event;
  }

  getEventsAfter(cursor: number): StreamEvent[] {
    return this.events.filter((e) => e.id > cursor);
  }

  formatSse(event: StreamEvent): string {
    return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`;
  }

  resolveApproval(
    callId: string,
    approved: boolean,
    feedback?: string,
    nowMs = 0,
  ): StreamEvent {
    if (
      this.status !== "WAITING_APPROVAL" ||
      this.pendingApprovalCallId !== callId
    ) {
      throw new Error(`No pending approval matching callId: ${callId}`);
    }
    this.pendingApprovalCallId = null;
    this.status = "ACTIVE";
    return this.emit(
      "tool-result",
      approved
        ? { callId, status: "APPROVED", feedback: feedback ?? null }
        : {
            callId,
            status: "REJECTED",
            reason: feedback ?? "User denied tool execution",
          },
      nowMs,
    );
  }

  injectSteering(instruction: string, nowMs = 0): StreamEvent {
    return this.emit("steering-injected", { instruction }, nowMs);
  }
}

// ---------------------------------------------------------------------------
// Server side: bounded ring buffer + cursor replay + SSE
// ---------------------------------------------------------------------------

export interface CursorPage {
  events: StreamEvent[];
  nextCursor: number;
  /** Events evicted before the requested cursor (the client must resync). */
  dropped: number;
  truncated: boolean;
}

export class EventRingBuffer {
  private readonly events: StreamEvent[] = [];
  private nextId = 1;
  public evicted = 0;

  constructor(readonly capacity: number = 1000) {
    if (capacity < 1) throw new Error("capacity must be positive");
  }

  publish(
    type: StreamEventType,
    payload: Record<string, unknown>,
    nowMs = 0,
  ): StreamEvent {
    const event = { id: this.nextId++, type, payload, timestampMs: nowMs };
    this.events.push(event);
    if (this.events.length > this.capacity) {
      this.events.shift();
      this.evicted++;
    }
    return event;
  }

  latestCursor(): number {
    return this.nextId - 1;
  }

  oldestId(): number {
    return this.events[0]?.id ?? this.nextId;
  }

  request(cursor: number, limit = 50): CursorPage {
    const dropped = Math.max(0, this.oldestId() - cursor - 1);
    const matching = this.events.filter((e) => e.id > cursor);
    const page = matching.slice(0, limit);
    const last = page[page.length - 1];
    return {
      events: page,
      nextCursor: last?.id ?? cursor,
      dropped,
      truncated: matching.length > page.length,
    };
  }

  static formatSse(event: StreamEvent): string {
    return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`;
  }
}

/** The local stand-in for the HTTP `/events?cursor=N` endpoint. */
export class StreamServer {
  readonly buffer: EventRingBuffer;

  constructor(capacity = 1000) {
    this.buffer = new EventRingBuffer(capacity);
  }

  publish(
    type: StreamEventType,
    payload: Record<string, unknown>,
    nowMs = 0,
  ): StreamEvent {
    return this.buffer.publish(type, payload, nowMs);
  }

  streamText(chunks: string[], nowMs = 0): void {
    for (const chunk of chunks)
      this.publish("text-delta", { delta: chunk }, nowMs);
    this.publish("finish", { reason: "stop" }, nowMs);
  }

  getEvents(cursor: number, limit = 50): CursorPage {
    return this.buffer.request(cursor, limit);
  }

  frames(cursor: number, limit = 50): string[] {
    return this.getEvents(cursor, limit).events.map((e) =>
      EventRingBuffer.formatSse(e),
    );
  }
}

// ---------------------------------------------------------------------------
// Client side: cursor buffering, gap detection, message reconstruction
// ---------------------------------------------------------------------------

export interface ParsedFrame {
  id: number;
  type: StreamEventType;
  payload: Record<string, unknown>;
}

export function parseSse(frame: string): ParsedFrame {
  const lines = frame.split("\n");
  const header = (key: string) =>
    lines.find((l) => l.startsWith(`${key}: `))?.slice(key.length + 2);
  const id = Number(header("id"));
  const type = header("event") as StreamEventType;
  const data = header("data");
  if (!Number.isInteger(id) || !type || data === undefined) {
    throw new Error("malformed SSE frame");
  }
  const payload: unknown = JSON.parse(data);
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new Error("malformed SSE data");
  }
  return { id, type, payload: payload as Record<string, unknown> };
}

export class StreamClient {
  private readonly buffered = new Map<number, ParsedFrame>();
  public lastCursor = 0;
  public gapDetected = false;

  constructor(private readonly server: StreamServer) {}

  /** Pull one page from the seam and buffer its frames (like an SSE reconnect). */
  pull(limit = 50): ParsedFrame[] {
    const page = this.server.getEvents(this.lastCursor, limit);
    if (page.dropped > 0) this.gapDetected = true;
    const fresh: ParsedFrame[] = [];
    for (const frame of page.events.map((e) => EventRingBuffer.formatSse(e))) {
      const parsed = parseSse(frame);
      if (parsed.id <= this.lastCursor || this.buffered.has(parsed.id))
        continue;
      if (
        this.buffered.size > 0 &&
        parsed.id > Math.max(...this.buffered.keys()) + 1
      ) {
        this.gapDetected = true;
      }
      this.buffered.set(parsed.id, parsed);
      this.lastCursor = Math.max(this.lastCursor, parsed.id);
      fresh.push(parsed);
    }
    return fresh;
  }

  /** Reconstruct the assistant message from text-delta frames in id order. */
  messageText(): string {
    return [...this.buffered.values()]
      .sort((a, b) => a.id - b.id)
      .filter((f) => f.type === "text-delta")
      .map((f) => String(f.payload.delta ?? f.payload.text ?? ""))
      .join("");
  }

  frameCount(): number {
    return this.buffered.size;
  }
}
