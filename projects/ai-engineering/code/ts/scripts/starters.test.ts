import { describe, expect, it } from "vitest";
import { budgetForPercent } from "../exercises/11.1/starter/index.ts";
import { daysBetween } from "../exercises/11.2/starter/index.ts";
import { MemoryScope } from "../exercises/11.3/starter/index.ts";
import { accuracy } from "../labs/10/starter/metrics.ts";
import { MemoryStore } from "../labs/11/starter/index.ts";
import { RecordedProvider } from "../projects/b-triage/starter/provider.ts";
import { TriageService } from "../projects/b-triage/starter/triage.ts";

/**
 * The starter side of M4 is the first thing a reader meets, and it is the one
 * thing that must never quietly pass. A starter that passes vacuously is a
 * silent content bug: the reader writes nothing, the tests are green, and
 * they believe they solved the exercise.
 *
 * So this file checks two things for every M4 target:
 *
 * 1. The starter module still *imports*. An import error is a broken book,
 *    not an unfinished exercise, and the two must not look the same.
 * 2. The starter's own unfinished entry point throws, and the message says
 *    which symbol the reader has to write. That is what distinguishes "the
 *    reader's TODO" from "the code is broken".
 *
 * The exercises 10.1-10.3 are covered by their own suites: those starters
 * implement part of the shape, so the failing assertion is the one that
 * proves the reader's part is missing. The messages below match the stubs
 * the starter files actually carry.
 */

/** The message a starter throws when its symbol is still the reader's TODO. */
const READER_TODO = /not implemented yet|Implement |TODO step /;

/** A message that means the code itself is broken, not the reader's TODO. */
const IMPORT_ERROR =
  /Cannot find (module|package)|is not exported from|does not provide an export|SyntaxError|ERR_MODULE_NOT_FOUND/;

describe("the M4 starters import cleanly", () => {
  it("loads every starter module without an import error", () => {
    // The imports at the top of this file already happened: if any of them
    // had failed, this file would not have run at all. This test is the
    // explicit statement of that, so the intent is written down.
    expect(typeof accuracy).toBe("function");
    expect(typeof budgetForPercent).toBe("function");
    expect(typeof daysBetween).toBe("function");
    expect(typeof MemoryScope).toBe("function");
    expect(typeof MemoryStore).toBe("function");
    expect(typeof TriageService).toBe("function");
  });
});

describe("the M4 starters fail for the reader's TODO, not for a broken build", () => {
  it("exercise 11.1: budgetForPercent is the reader's TODO", () => {
    expect(() => budgetForPercent(100, 50)).toThrow(READER_TODO);
    expect(() => budgetForPercent(100, 50)).not.toThrow(IMPORT_ERROR);
  });

  it("exercise 11.2: daysBetween is the reader's TODO", () => {
    expect(() => daysBetween("2026-11-01", "2026-11-08")).toThrow(READER_TODO);
    expect(() => daysBetween("2026-11-01", "2026-11-08")).not.toThrow(
      IMPORT_ERROR,
    );
  });

  it("exercise 11.3: MemoryScope is the reader's TODO", () => {
    expect(() => new MemoryScope()).toThrow(READER_TODO);
    expect(() => new MemoryScope()).not.toThrow(IMPORT_ERROR);
  });

  it("lab 10: accuracy is the reader's TODO", () => {
    expect(() => accuracy([])).toThrow(READER_TODO);
    expect(() => accuracy([])).not.toThrow(IMPORT_ERROR);
  });

  it("lab 11: MemoryStore.remember is the reader's TODO", () => {
    const store = new MemoryStore();
    expect(() =>
      store.remember("sam", "Prefers dark mode.", "semantic"),
    ).toThrow(READER_TODO);
    expect(() =>
      store.remember("sam", "Prefers dark mode.", "semantic"),
    ).not.toThrow(IMPORT_ERROR);
  });

  it("project B: triage is the reader's TODO, with its step number", async () => {
    const service = new TriageService({
      provider: new RecordedProvider(),
      pricePerMillionTokens: 2,
    });
    let message = "";
    try {
      // triage is async, so it rejects rather than throwing: the rejection is
      // what carries the reader's TODO message.
      await service.triage({
        subject: "Anything at all",
        body: "Anything at all.",
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/TODO step \d/);
    expect(message).not.toMatch(IMPORT_ERROR);
  });
});
