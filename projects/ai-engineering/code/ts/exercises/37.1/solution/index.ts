/**
 * Exercise 37.1 Solution: Server-Sent Events (SSE) Protocol Encoder and Parser
 */

export interface SseMessage {
  id?: string;
  event?: string;
  data: string;
}

export class SseCodec {
  encode(msg: SseMessage): string {
    let out = "";
    if (msg.id !== undefined) {
      out += `id: ${msg.id}\n`;
    }
    if (msg.event !== undefined) {
      out += `event: ${msg.event}\n`;
    }
    const lines = msg.data.split("\n");
    for (const line of lines) {
      out += `data: ${line}\n`;
    }
    out += "\n";
    return out;
  }

  parse(raw: string): SseMessage[] {
    const messages: SseMessage[] = [];
    const blocks = raw.split(/\r?\n\r?\n/);

    for (const block of blocks) {
      if (!block.trim()) continue;

      let id: string | undefined;
      let event: string | undefined;
      const dataLines: string[] = [];

      const lines = block.split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith(":")) continue; // a comment line, often a keep-alive
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        let value = colon < 0 ? "" : line.slice(colon + 1);
        if (value.startsWith(" ")) value = value.slice(1); // the spec removes one space, no more
        if (field === "id") {
          id = value;
        } else if (field === "event") {
          event = value;
        } else if (field === "data") {
          dataLines.push(value);
        }
      }

      if (dataLines.length > 0 || id !== undefined || event !== undefined) {
        messages.push({
          id,
          event,
          data: dataLines.join("\n"),
        });
      }
    }

    return messages;
  }
}
