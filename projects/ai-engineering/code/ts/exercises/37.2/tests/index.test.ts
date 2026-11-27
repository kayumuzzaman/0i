import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 37.2: Resumable Stream Buffer with Cursor Tracking & Replay", () => {
  it("appends events and summarizes turn activity", () => {
    const buffer = new exMod.ResumableStreamBuffer();
    buffer.append("turn-1", 1, "text-delta", { text: "Hello" }, 100);
    buffer.append("turn-1", 2, "tool-call", { name: "search" }, 150);
    buffer.append("turn-1", 3, "finish", {}, 200);

    const summary = buffer.getTurnSummary("turn-1");
    expect(summary).not.toBeNull();
    expect(summary?.eventCount).toBe(3);
    expect(summary?.firstEventId).toBe(1);
    expect(summary?.lastEventId).toBe(3);
  });

  it("replays events strictly after specified cursor", () => {
    const buffer = new exMod.ResumableStreamBuffer();
    buffer.append("turn-A", 1, "text-delta", { text: "Part 1" }, 10);
    buffer.append("turn-A", 2, "text-delta", { text: "Part 2" }, 20);
    buffer.append("turn-A", 3, "text-delta", { text: "Part 3" }, 30);
    buffer.append("turn-B", 1, "text-delta", { text: "Other turn" }, 40);

    const replayed = buffer.replay("turn-A", 1);
    expect(replayed).toHaveLength(2);
    expect(replayed[0].eventId).toBe(2);
    expect(replayed[1].eventId).toBe(3);
    expect(replayed[0].turnId).toBe("turn-A");
  });

  it("prunes expired events according to TTL cutoff", () => {
    const buffer = new exMod.ResumableStreamBuffer();
    buffer.append("turn-1", 1, "text", {}, 1_000);
    buffer.append("turn-1", 2, "text", {}, 2_000);
    buffer.append("turn-2", 1, "text", {}, 5_000);

    // Prune events older than 2,000ms at now = 5,000 -> cutoff is 3,000ms
    const pruned = buffer.prune(2_000, 5_000);
    expect(pruned).toBe(2); // Events at 1,000 and 2,000 removed

    const remaining = buffer.replay("turn-2", 0);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].timestampMs).toBe(5_000);
  });
});
