import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as LabModule from "../solution/agent_stream_server.ts";

const labMod = await load<typeof LabModule>("agent_stream_server");

describe("Lab 37: resumable streaming agent server & front-end seam", () => {
  it("Checkpoint 1: SSE framing, approval gates and steering", () => {
    const session = new labMod.AgentStreamSession("s1");
    const delta = session.emit("text-delta", { delta: "Hello" }, 10);
    const frame = session.formatSse(delta);
    expect(frame).toBe('id: 1\nevent: text-delta\ndata: {"delta":"Hello"}\n\n');
    expect(labMod.parseSse(frame)).toEqual({
      id: 1,
      type: "text-delta",
      payload: { delta: "Hello" },
    });
    expect(session.getEventsAfter(0)).toHaveLength(1);
    expect(session.getEventsAfter(1)).toHaveLength(0);

    session.emit("tool-call", { callId: "c1", name: "refund" }, 20);
    expect(session.emit("approval-required", { callId: "c1" }, 30).id).toBe(3);
    expect(session.status).toBe("WAITING_APPROVAL");
    expect(() => session.resolveApproval("wrong", true)).toThrow(
      /No pending approval/,
    );

    const steering = session.injectSteering("only small refunds", 40);
    expect(steering.payload.instruction).toBe("only small refunds");
    const result = session.resolveApproval("c1", false, "too risky", 50);
    expect(result.payload.status).toBe("REJECTED");
    expect(session.status).toBe("ACTIVE");
    expect(session.pendingApprovalCallId).toBeNull();
  });

  it("Checkpoint 2: cursor replay resumes without duplicating events", () => {
    const server = new labMod.StreamServer();
    server.streamText(["Hel", "lo", " wor", "ld"], 100);
    expect(server.buffer.latestCursor()).toBe(5);

    const client = new labMod.StreamClient(server);
    expect(client.pull(2)).toHaveLength(2);
    expect(client.lastCursor).toBe(2);
    expect(client.messageText()).toBe("Hello");

    server.publish("text-delta", { delta: "!" }, 200);
    const resumed = client.pull();
    expect(resumed.map((f) => f.id)).toEqual([3, 4, 5, 6]);
    expect(client.lastCursor).toBe(6);
    expect(client.messageText()).toBe("Hello world!");
    expect(client.gapDetected).toBe(false);

    // A reconnect that asks for the same cursor gets nothing new.
    expect(client.pull()).toHaveLength(0);
    expect(client.frameCount()).toBe(6);
  });

  it("Checkpoint 3: eviction and pagination are reported, not hidden", () => {
    const server = new labMod.StreamServer(4);
    for (let i = 1; i <= 10; i++)
      server.publish("text-delta", { delta: String(i) });
    expect(server.buffer.evicted).toBe(6);
    expect(server.buffer.oldestId()).toBe(7);

    const page = server.getEvents(0, 2);
    expect(page.events.map((e) => e.id)).toEqual([7, 8]);
    expect(page.nextCursor).toBe(8);
    expect(page.dropped).toBe(6);
    expect(page.truncated).toBe(true);

    const client = new labMod.StreamClient(server);
    client.pull(2);
    expect(client.gapDetected).toBe(true); // tells the UI to resync
    expect(server.frames(0, 2)).toHaveLength(2);
  });

  it("Mutation: malformed SSE is rejected instead of yielding phantom text", () => {
    expect(() =>
      labMod.parseSse("id: nope\nevent: text-delta\ndata: {}\n\n"),
    ).toThrow(/malformed SSE/);
    const server = new labMod.StreamServer();
    const client = new labMod.StreamClient(server);
    expect(client.pull()).toHaveLength(0);
    expect(client.messageText()).toBe("");
  });
});
