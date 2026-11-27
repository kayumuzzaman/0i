/**
 * Exercise 37.1 Starter: Server-Sent Events (SSE) Protocol Encoder and Parser
 */

export interface SseMessage {
  id?: string;
  event?: string;
  data: string;
}

export class SseCodec {
  encode(_msg: SseMessage): string {
    // TODO: Encode id, event, and data lines terminated by double newline
    return "";
  }

  parse(_raw: string): SseMessage[] {
    // TODO: Split stream into event blocks and parse id, event, and multi-line data
    return [];
  }
}
