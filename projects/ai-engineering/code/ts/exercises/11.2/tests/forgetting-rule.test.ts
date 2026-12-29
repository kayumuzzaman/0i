import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { daysBetween, recallWithAging } = await load<typeof Solution>("index");

const TODAY = "2026-11-21";

/** EXAMPLE facts, dated so the ageing rule has something to act on. */
const MEMORIES = [
  {
    id: "mem-1",
    userId: "sam",
    text: "Prefers dark mode.",
    kind: "semantic",
    createdAt: "2026-11-21",
  },
  {
    id: "mem-2",
    userId: "sam",
    text: "Deploys on Fridays.",
    kind: "procedural",
    createdAt: "2026-11-11",
  },
  {
    id: "mem-3",
    userId: "sam",
    text: "Used the old cache layout.",
    kind: "episodic",
    createdAt: "2026-08-01",
  },
  {
    id: "mem-4",
    userId: "alex",
    text: "Prefers dark mode.",
    kind: "semantic",
    createdAt: "2026-11-20",
  },
];

describe("counting the days between two dates", () => {
  it("counts the days in a month", () => {
    expect(daysBetween("2026-11-01", "2026-11-21")).toBe(20);
    expect(daysBetween("2026-11-21", "2026-11-22")).toBe(1);
    expect(daysBetween("2026-11-21", "2026-11-21")).toBe(0);
  });

  it("counts the days across a month boundary", () => {
    expect(daysBetween("2026-10-31", "2026-11-01")).toBe(1);
    expect(daysBetween("2026-01-31", "2026-02-01")).toBe(1);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });

  it("counts the days across a year boundary", () => {
    expect(daysBetween("2025-12-31", "2026-01-01")).toBe(1);
    expect(daysBetween("2026-01-01", "2026-12-31")).toBe(364);
    expect(daysBetween("2026-01-01", "2027-01-01")).toBe(365);
    // A fact dated tomorrow is one day in the future, not a year old.
    expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1);
    expect(daysBetween("2028-03-01", "2024-03-01")).toBe(-1461);
  });

  it("knows about leap years", () => {
    // 2024 is a leap year; 2026 is not.
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2);
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1);
    expect(daysBetween("2026-01-01", "2027-01-01")).toBe(365);
    // 1900 was not a leap year; 2000 was.
    expect(daysBetween("1900-02-28", "1900-03-01")).toBe(1);
    expect(daysBetween("2000-02-28", "2000-03-01")).toBe(2);
  });

  it("counts backwards when the dates are the other way round", () => {
    expect(daysBetween("2026-11-21", "2026-11-01")).toBe(-20);
  });

  it("rejects a date that is not in the ISO form", () => {
    for (const bad of ["2026-1-1", "21-11-2026", "2026/11/21", "today", ""]) {
      expect(() => daysBetween(bad, TODAY)).toThrow(RangeError);
      expect(() => daysBetween(TODAY, bad)).toThrow(RangeError);
    }
  });
});

describe("the forgetting rule", () => {
  it("returns the facts that are still in date", () => {
    const result = recallWithAging(MEMORIES, "sam", "dark", TODAY, 30);
    expect(result.memories.map((m) => m.id)).toEqual(["mem-1"]);
    expect(result.agedOut).toEqual([]);
  });

  it("ages out the facts that are too old and says why", () => {
    // mem-3 was created on 2026-08-01, which is 112 days before 2026-11-21.
    const result = recallWithAging(MEMORIES, "sam", "cache", TODAY, 30);
    expect(result.memories).toEqual([]);
    expect(result.agedOut).toEqual([
      {
        id: "mem-3",
        text: "Used the old cache layout.",
        reason: "older than 30 days",
      },
    ]);
  });

  it("keeps a fact that is exactly maxAgeDays old", () => {
    // mem-2 was created on 2026-11-11, which is exactly 10 days before.
    const result = recallWithAging(MEMORIES, "sam", "deploys", TODAY, 10);
    expect(result.memories.map((m) => m.id)).toEqual(["mem-2"]);
    expect(result.agedOut).toEqual([]);
  });

  it("ages out a fact one day past the limit", () => {
    const result = recallWithAging(MEMORIES, "sam", "deploys", TODAY, 9);
    expect(result.memories).toEqual([]);
    expect(result.agedOut.map((a) => a.id)).toEqual(["mem-2"]);
    expect(result.agedOut[0]?.reason).toBe("older than 9 days");
  });

  it("matches the query word by word, as Lab 11 does", () => {
    const result = recallWithAging(MEMORIES, "sam", "fridays", TODAY, 30);
    expect(result.memories.map((m) => m.id)).toEqual(["mem-2"]);
    // "dark mode" needs both words, and mem-1 has both.
    expect(
      recallWithAging(MEMORIES, "sam", "dark mode", TODAY, 30).memories.map(
        (m) => m.id,
      ),
    ).toEqual(["mem-1"]);
    // "dark fridays" needs both words, and no fact has both.
    expect(
      recallWithAging(MEMORIES, "sam", "dark fridays", TODAY, 30).memories,
    ).toEqual([]);
  });

  it("recalls every fact for the user when the query is empty", () => {
    const result = recallWithAging(MEMORIES, "sam", "", TODAY, 30);
    expect(result.memories.map((m) => m.id)).toEqual(["mem-1", "mem-2"]);
    expect(result.agedOut.map((a) => a.id)).toEqual(["mem-3"]);
  });

  it("never returns another user's facts", () => {
    const result = recallWithAging(MEMORIES, "alex", "", TODAY, 30);
    expect(result.memories.map((m) => m.id)).toEqual(["mem-4"]);
  });

  it("does not delete the fact it aged out", () => {
    // The rule only changes what a recall returns; the store still holds it.
    recallWithAging(MEMORIES, "sam", "cache", TODAY, 30);
    expect(MEMORIES.map((m) => m.id)).toContain("mem-3");
  });

  it("rejects a negative maximum age", () => {
    for (const maxAge of [-1, Number.NaN]) {
      expect(() => recallWithAging(MEMORIES, "sam", "", TODAY, maxAge)).toThrow(
        RangeError,
      );
    }
  });
});
