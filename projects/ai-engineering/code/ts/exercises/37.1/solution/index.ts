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
        if (line.startsWith("id:")) {
          id = line.slice(3).trim();
        } else if (line.startsWith("event:")) {
          event = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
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
