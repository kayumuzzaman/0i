import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { estimateTokens } from "../../../shared/prompts/index.ts";
import type * as Solution from "../solution/index.ts";

const { MemoryStore, compact, packContext, DEFAULT_SYSTEM_TASK, SYSTEM_ROLE } =
  await load<typeof Solution>("index");

/**
 * The token counts below are hand-checkable: `estimateTokens(text)` is
 * `ceil(utf8 bytes / 4)`, so a reader can count the bytes of each string and
 * divide by four.
 *
 *   "The user's name is Sam."                        23 bytes ->  6 tokens
 *   "Sam asked about the deployment last week."      41 bytes -> 11 tokens
 *   "Release notes: the cache fix ships on Friday."  45 bytes -> 12 tokens
 *   the system section                              122 bytes -> 31 tokens
 */
const PROFILE = "The user's name is Sam.";
const HISTORY = "Sam asked about the deployment last week.";
const DOCUMENT = "Release notes: the cache fix ships on Friday.";

const SYSTEM_TEXT = `## ROLE\n${SYSTEM_ROLE}\n\n## TASK\n${DEFAULT_SYSTEM_TASK}`;

/**
 * The sources are listed in the order they would arrive, which is not the
 * order of their priority: the packer must reorder them.
 */
const SOURCES = [
  { id: "history", origin: "history", text: HISTORY, priority: 5 },
  { id: "doc", origin: "retrieval", text: DOCUMENT, priority: 1 },
  { id: "profile", origin: "profile", text: PROFILE, priority: 10 },
];

const FIXED_DATE = "2026-11-21";

describe("checkpoint 1: the lab works offline, with the recordings only", () => {
  it("packs, recalls and forgets without any network or key", () => {
    const store = new MemoryStore({ now: () => FIXED_DATE });
    const memory = store.remember("sam", "Prefers dark mode.", "semantic");
    expect(memory.id).toBe("mem-1");
    expect(memory.createdAt).toBe(FIXED_DATE);

    const recalled = store.recall("sam", "dark mode");
    expect(recalled.memories.map((m) => m.text)).toEqual([
      "Prefers dark mode.",
    ]);
    expect(recalled.agedOut).toEqual([]);

    expect(store.forget("sam", memory.id)).toBe(true);
    expect(store.forget("sam", memory.id)).toBe(false);
    expect(store.recall("sam", "dark").memories).toEqual([]);
  });

  it("keeps the recorded session's facts across sessions when a path is given", () => {
    const folder = mkdtempSync(join(tmpdir(), "lab11-"));
    const path = join(folder, "memory.json");
    try {
      const first = new MemoryStore({ path, now: () => FIXED_DATE });
      first.remember("sam", "Prefers dark mode.", "semantic");
      first.remember("sam", "Deploys on Fridays.", "procedural");

      // A second store over the same file is a second session.
      const second = new MemoryStore({ path, now: () => FIXED_DATE });
      expect(second.list("sam").map((m) => m.text)).toEqual([
        "Deploys on Fridays.",
        "Prefers dark mode.",
      ]);
      expect(readFileSync(path, "utf8")).toContain("Prefers dark mode.");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("checkpoint 2: the packer respects the budget", () => {
  it("counts the system section and every source with the shared estimate", () => {
    const result = packContext(SOURCES, 100);
    expect(estimateTokens(SYSTEM_TEXT)).toBe(31);
    expect(estimateTokens(PROFILE)).toBe(6);
    expect(estimateTokens(HISTORY)).toBe(11);
    expect(estimateTokens(DOCUMENT)).toBe(12);
    // 31 + 6 + 11 + 12 = 60, and 60 <= 100: everything is packed.
    expect(result.packed.map((item) => item.id)).toEqual([
      "profile",
      "history",
      "doc",
    ]);
    expect(result.tokens).toBe(60);
    expect(result.budget).toBe(100);
    expect(result.system).toBe(SYSTEM_TEXT);
  });

  it("drops the lowest priority source first when the budget runs out", () => {
    // 31 + 6 = 37, then 37 + 11 = 48 fits, but 48 + 12 = 60 does not.
    const result = packContext(SOURCES, 50);
    expect(result.packed.map((item) => item.id)).toEqual([
      "profile",
      "history",
    ]);
    expect(result.tokens).toBe(48);
    expect(result.dropped.map((item) => item.id)).toEqual(["doc"]);
    expect(result.tokens).toBeLessThanOrEqual(result.budget);
  });

  it("keeps the reserve out of the window and names the reason", () => {
    // With a reserve of 20 the effective budget is 40: 31 + 6 = 37 fits,
    // 37 + 11 = 48 does not. 48 <= 60, so the source would have fitted
    // without the reserve: the reason is "reserve", not "budget".
    const result = packContext(SOURCES, 60, { reserve: 20 });
    expect(result.packed.map((item) => item.id)).toEqual(["profile"]);
    expect(result.tokens).toBe(37);
    expect(result.dropped.map((item) => item.reason)).toEqual([
      "reserve",
      "reserve",
    ]);
    expect(result.budget).toBe(60);
  });

  it("names a source that does not fit at all as a budget drop", () => {
    // 31 + 6 = 37 fits; 37 + 11 = 48 does not, and 48 > 45 even with no reserve.
    const result = packContext(SOURCES, 45);
    expect(result.packed.map((item) => item.id)).toEqual(["profile"]);
    expect(result.dropped.map((item) => item.reason)).toEqual([
      "budget",
      "budget",
    ]);
  });

  it("never exceeds the budget at any boundary", () => {
    // The sweep starts at 31, not 30: the system section alone is 31 tokens
    // and it is not droppable, so at a budget of 30 the packer legitimately
    // returns 31. That is the one budget the packer cannot honour, and the
    // rule below starts just above it.
    //
    // The admission test is `used + tokens <= effectiveBudget`, and this
    // sweep is what pins that operator: without it, `<=` could become `<` or
    // `<= budget + 1` and every other test would still pass.
    for (let budget = 31; budget <= 70; budget += 1) {
      const result = packContext(SOURCES, budget);
      expect(result.tokens).toBeLessThanOrEqual(budget);
    }
  });
});

describe("checkpoint 3: the packer names what it dropped and why", () => {
  it("gives every dropped item its id, origin, tokens and a reason", () => {
    const result = packContext(SOURCES, 50);
    expect(result.dropped).toEqual([
      {
        id: "doc",
        origin: "retrieval",
        text: DOCUMENT,
        tokens: 12,
        reason: "budget",
      },
    ]);
  });

  it("tries the sources by priority, and in the given order when asked", () => {
    const byPriority = packContext(SOURCES, 50);
    expect(byPriority.packed.map((item) => item.id)).toEqual([
      "profile",
      "history",
    ]);
    // The given order is history, doc, profile: history takes 31 + 11 = 42,
    // doc would take 54 and does not fit, and profile takes 42 + 6 = 48.
    const byGiven = packContext(SOURCES, 50, { order: "given" });
    expect(byGiven.packed.map((item) => item.id)).toEqual([
      "history",
      "profile",
    ]);
    expect(byGiven.dropped.map((item) => item.id)).toEqual(["doc"]);
  });

  it("reports a required source that does not fit, and says it was required", () => {
    // The question is the one source the packer must never drop. Here it is
    // 8 tokens and the system section is 31, so a budget of 37 leaves 6
    // tokens: not enough for the question. A budget of 39 is just enough.
    const required = {
      id: "question",
      origin: "user",
      text: "When does the cache fix ship?",
      priority: 100,
      required: true,
    };
    const ordinary = { ...required, required: false };

    // The required source that does not fit is reported with its own reason,
    // so a caller can tell it apart from an ordinary drop.
    const tight = packContext([required], 37);
    expect(tight.packed).toEqual([]);
    expect(tight.dropped.map((item) => item.reason)).toEqual(["required"]);

    // The same source without the flag is dropped like any other source.
    const loose = packContext([ordinary], 37);
    expect(loose.packed).toEqual([]);
    expect(loose.dropped.map((item) => item.reason)).toEqual(["budget"]);

    // And when it fits, the flag makes no difference at all.
    const roomy = packContext([required], 39);
    expect(roomy.packed.map((item) => item.id)).toEqual(["question"]);
    expect(roomy.dropped).toEqual([]);
  });
});

describe("checkpoint 4: forgetting really removes the fact", () => {
  it("removes the memory from the list, the recall and the file", () => {
    const folder = mkdtempSync(join(tmpdir(), "lab11-"));
    const path = join(folder, "memory.json");
    try {
      const store = new MemoryStore({ path, now: () => FIXED_DATE });
      const keep = store.remember("sam", "Prefers dark mode.", "semantic");
      const drop = store.remember("sam", "Deploys on Fridays.", "procedural");
      expect(store.list("sam")).toHaveLength(2);

      expect(store.forget("sam", drop.id)).toBe(true);
      expect(store.list("sam").map((m) => m.id)).toEqual([keep.id]);
      expect(store.recall("sam", "fridays").memories).toEqual([]);
      expect(store.recall("sam", "fridays").agedOut).toEqual([]);
      expect(readFileSync(path, "utf8")).not.toContain("Deploys on Fridays.");

      // A fresh store over the same file does not know the fact either.
      const fresh = new MemoryStore({ path, now: () => FIXED_DATE });
      expect(fresh.list("sam").map((m) => m.id)).toEqual([keep.id]);
      expect(fresh.recall("sam", "fridays").memories).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("will not forget another user's fact", () => {
    const store = new MemoryStore({ now: () => FIXED_DATE });
    const memory = store.remember("sam", "Prefers dark mode.", "semantic");
    expect(store.forget("alex", memory.id)).toBe(false);
    expect(store.list("sam")).toHaveLength(1);
    expect(store.forget("sam", "mem-999")).toBe(false);
  });
});

describe("the compaction helper", () => {
  const MESSAGES = [
    {
      role: "user" as const,
      text: "I am Sam, and I work on the cache team at Kestrel.",
    },
    {
      role: "assistant" as const,
      text: "Good to meet you, Sam. The cache team ships on Fridays.",
    },
    { role: "user" as const, text: "What is in the release notes?" },
    { role: "assistant" as const, text: "The cache fix ships on Friday." },
  ];

  it("keeps the recent turns and summarises the older ones", () => {
    // The turns cost 13, 14, 8 and 8 tokens. In a budget of 28 the two
    // recent turns (16 tokens) are kept; the two older ones (27 tokens)
    // become the summary "Earlier conversation: i am sam; good to meet",
    // which costs 11 tokens: cheaper than the turns it replaces, and
    // 16 + 11 = 27 fits the budget.
    const result = compact(MESSAGES, 28);
    expect(result.summary).toBe("Earlier conversation: i am sam; good to meet");
    expect(result.messages[0]?.text).toBe(result.summary);
    expect(result.messages.slice(1).map((m) => m.text)).toEqual([
      "What is in the release notes?",
      "The cache fix ships on Friday.",
    ]);
    expect(result.dropped).toBe(2);
    expect(result.tokens).toBe(27);
    expect(result.tokens).toBeLessThanOrEqual(28);
  });

  it("drops the older turns when the summary would not fit the budget", () => {
    // The same turns in a budget of 20: the summary would need 16 + 11 = 27
    // tokens, so it is not worth having and the older turns go.
    const result = compact(MESSAGES, 20);
    expect(result.summary).toBeNull();
    expect(result.messages.map((m) => m.text)).toEqual([
      "What is in the release notes?",
      "The cache fix ships on Friday.",
    ]);
    expect(result.dropped).toBe(2);
  });

  it("changes nothing when everything fits", () => {
    const messages = [
      { role: "user" as const, text: "Hello." },
      { role: "assistant" as const, text: "Hi." },
    ];
    const result = compact(messages, 100);
    expect(result.summary).toBeNull();
    expect(result.messages).toEqual(messages);
    expect(result.dropped).toBe(0);
  });
});

describe("the store refuses a fact that is not one", () => {
  it("rejects a blank fact and an unknown kind", () => {
    const store = new MemoryStore({ now: () => FIXED_DATE });
    expect(() => store.remember("sam", "   ", "semantic")).toThrow(
      /nonblank fact/,
    );
    // "nonsense" is not a MemoryKind, so it cannot be typed as one: the cast
    // is how a value that slipped past the type system gets to the runtime
    // guard, which is exactly what this test is checking.
    const bogusKind = "nonsense" as unknown as Solution.MemoryKind;
    expect(() => store.remember("sam", "A fact.", bogusKind)).toThrow(/kind/);
  });
});
