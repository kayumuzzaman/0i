/**
 * Chapter 37 Example: Agent Front Ends, Streaming Protocols & Channel Adapters
 *
 * Demonstrates:
 * 1. SSE streaming protocol for agent turns (deltas, tool calls, approval gates).
 * 2. Inbound Slack message translation (Teams is Exercise 37.3).
 * 3. Resumable event buffer with cursor tracking.
 */

export interface AgentStreamEvent {
  id: number;
  type:
    | "text-delta"
    | "tool-call"
    | "approval-required"
    | "tool-result"
    | "finish";
  payload: Record<string, unknown>;
}

export class AgentStreamBuffer {
  private events: AgentStreamEvent[] = [];
  private nextId = 1;

  emit(
    type: AgentStreamEvent["type"],
    payload: Record<string, unknown>,
  ): AgentStreamEvent {
    const event: AgentStreamEvent = {
      id: this.nextId++,
      type,
      payload,
    };
    this.events.push(event);
    return event;
  }

  getEventsSince(cursor: number): AgentStreamEvent[] {
    return this.events.filter((e) => e.id > cursor);
  }
}

export function formatSse(event: AgentStreamEvent): string {
  const data = JSON.stringify(event.payload);
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${data}\n\n`;
}

export interface SlackWebhookPayload {
  channel_id: string;
  user_id: string;
  text: string;
}

export function adaptSlackMessage(payload: SlackWebhookPayload): {
  channel: string;
  user: string;
  text: string;
} {
  return {
    channel: payload.channel_id,
    user: payload.user_id,
    text: payload.text.trim(),
  };
}

export function runDemo(): void {
  console.log("=== Chapter 37: Agent Front Ends and Streaming Channels ===");

  const buffer = new AgentStreamBuffer();

  // 1. Text delta
  const e1 = buffer.emit("text-delta", {
    text: "I will inspect the production database.",
  });
  console.log(
    `[SSE Event ${e1.id}] type=${e1.type} content='${e1.payload.text}'`,
  );

  // 2. Tool call
  const e2 = buffer.emit("tool-call", {
    name: "query_db",
    args: { table: "users", limit: 5 },
  });
  console.log(
    `[SSE Event ${e2.id}] type=${e2.type} name='${e2.payload.name}' args=${JSON.stringify(e2.payload.args)}`,
  );

  // 3. Approval required
  const e3 = buffer.emit("approval-required", {
    tool: "delete_records",
    call_id: "call_99",
  });
  console.log(
    `[SSE Event ${e3.id}] type=${e3.type} tool='${e3.payload.tool}' call_id='${e3.payload.call_id}'`,
  );

  // Simulated approval
  console.log("[Approval Gate] User approved call_99: confirmed");

  // 4. Tool result
  const e4 = buffer.emit("tool-result", {
    call_id: "call_99",
    output: "Successfully updated 5 records.",
  });
  console.log(
    `[SSE Event ${e4.id}] type=${e4.type} call_id='${e4.payload.call_id}' output='${e4.payload.output}'`,
  );

  // 5. Slack channel adapter
  const slackPayload: SlackWebhookPayload = {
    channel_id: "C0123",
    user_id: "U456",
    text: "Run diagnostic",
  };
  const adapted = adaptSlackMessage(slackPayload);
  console.log(
    `[Channel Adapter] Inbound Slack message converted: channel=${adapted.channel} user=${adapted.user} text='${adapted.text}'`,
  );

  // 6. Resumable stream buffer replay
  const missedEvents = buffer.getEventsSince(2);
  console.log(
    `[Stream Resumption] Client reconnected with cursor=2; replayed ${missedEvents.length} events`,
  );

  console.log("=== End Front End Demo ===");
}

if (import.meta.url.endsWith(process.argv[1] || "")) {
  runDemo();
}
