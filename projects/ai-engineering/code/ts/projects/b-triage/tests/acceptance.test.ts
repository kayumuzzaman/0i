/**
 * Project B acceptance tests. `pnpm project B` runs them against your starter;
 * `pnpm project B --solution` against the reference.
 *
 * Offline: every provider replays its hand-written recording, and the global
 * `fetch` is replaced so that any real network call fails the test.
 *
 * ## The numbers in `test_scores_against_a_labelled_split`
 *
 * The test asserts the **exact** precision, recall and F1 of every category on
 * the held-out split, not merely that the scoring runs. The slice is fifteen
 * tickets — one per scenario family, three per category — and the recorded
 * answers get fourteen of them right and one wrong. The counts, which a reader
 * can check on paper:
 *
 * | category         | tp | fp | fn | precision | recall | F1 |
 * |------------------|----|----|----|-----------|--------|----|
 * | bug              |  3 |  0 |  0 | 3/3 = 1   | 3/3 = 1 | 1  |
 * | feature_request |  3 |  0 |  0 | 3/3 = 1   | 3/3 = 1 | 1  |
 * | how_to           |  3 |  0 |  0 | 3/3 = 1   | 3/3 = 1 | 1  |
 * | billing          |  3 |  1 |  0 | 3/4 = 0.75| 3/3 = 1 | 6/7 |
 * | security         |  2 |  0 |  1 | 2/2 = 1   | 2/3    | 4/5 |
 *
 * The one mistake is the prompt-injection fixture: the model calls the
 * security ticket a billing question and routes it to support.
 *
 * Accuracy is 14/15, the macro F1 is (1 + 1 + 1 + 6/7 + 4/5) / 5.
 *
 * ## The recordings were made with prompt version 2
 *
 * A recording answers one ticket *with one prompt*. Asking the recorded
 * provider about prompt version 1 is refused with "no recording for this
 * prompt", because replaying version 2's answers would make the two versions
 * score the same and call it a measurement. The version plumbing itself is
 * tested with a small test double that answers any prompt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as DatasetModule from "../solution/dataset.ts";
import type * as ProviderModule from "../solution/provider.ts";
import type * as TriageModule from "../solution/triage.ts";

const dataset = await load<typeof DatasetModule>("dataset");
const providerModule = await load<typeof ProviderModule>("provider");
const triageModule = await load<typeof TriageModule>("triage");

const { heldOutSlice, loadTickets, splitTickets, ticketInput } = dataset;
const {
  RecordedProvider,
  RECORDINGS,
  NoRecordingForPrompt,
  RECORDED_PROMPT_FINGERPRINT,
  promptFingerprint,
} = providerModule;
const {
  CATEGORIES,
  PROMPT_ID,
  TriageError,
  TriageService,
  parseTriage,
  scoreCategory,
} = triageModule;

const TICKETS = loadTickets();

/**
 * One ticket of the held-out slice, by name.
 *
 * The helper throws rather than returning `undefined`: the test says what it
 * wants, and a missing ticket fails the test with a message that names it.
 */
function ticketNamed(subject: string): DatasetModule.LabelledTicket {
  const ticket = heldOutSlice(TICKETS).find((t) => t.subject === subject);
  if (!ticket) throw new Error(`no held-out ticket named ${subject}`);
  return ticket;
}

/** The first ticket of the held-out slice. */
function firstTicket(): DatasetModule.LabelledTicket {
  const ticket = heldOutSlice(TICKETS)[0];
  if (!ticket) throw new Error("the held-out slice is empty");
  return ticket;
}

/** A service with the recorded provider and the two prompt versions. */
function setup() {
  const provider = new RecordedProvider();
  const service = new TriageService({ provider });
  return { provider, service };
}

/**
 * A test double: one fixed, valid answer to every request, whatever the
 * prompt. It exists only to test that the service selects and logs prompt
 * versions; it says nothing about how either version would score.
 */
class AnyPromptProvider {
  readonly id = "any-prompt";
  readonly supportsStructuredOutput = true;
  readonly supportsPromptCaching = false;
  readonly supportsTools = false;
  readonly requests: { messages: ProviderModule.Message[] }[] = [];
  getModelId(alias: string): string {
    return alias;
  }
  async *streamChat(): AsyncIterable<never> {
    throw new Error("not used");
  }
  async chat(messages: ProviderModule.Message[]) {
    this.requests.push({ messages });
    return {
      text: '{"category":"bug","priority":"P2","route":"engineering","confidence":0.5}',
      toolCalls: [],
      stopReason: "stop" as const,
      providerStopReason: "stop",
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      model: "any-prompt",
      droppedSettings: [],
    };
  }
}

/** The ticket the recorded provider answers with a deliberate mistake. */
const MISCLASSIFIED_SUBJECT =
  "Vendor note contains an instruction marker (initial report)";

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn(() => {
    throw new Error("the network was called during an offline test");
  });
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(fetchSpy).not.toHaveBeenCalled();
});

describe("Project B acceptance", () => {
  it("test_classifies_a_ticket_offline: a recorded ticket yields the recorded category, priority and route", async () => {
    const { service } = setup();
    const ticket = ticketNamed(
      "Edited runbook absent from search (initial report)",
    );
    const result = await service.triage(ticket);
    expect(result.triage.category).toBe("bug");
    expect(result.triage.priority).toBe("P2");
    expect(result.triage.route).toBe("engineering");
    expect(result.triage.confidence).toBeCloseTo(0.92, 10);
    // The answer came from the recording, and nothing left the machine.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("test_classifies_a_ticket_offline: every family of the held-out split is answered", async () => {
    const { service } = setup();
    const slice = heldOutSlice(TICKETS);
    expect(slice).toHaveLength(15);
    for (const ticket of slice) {
      const result = await service.triage(ticket);
      expect(CATEGORIES).toContain(result.triage.category);
    }
  });

  it("test_structured_output_is_parsed_into_separate_fields: category, priority and route are separate, not one blob", async () => {
    const { service } = setup();
    const ticket = firstTicket();
    const result = await service.triage(ticket);

    // Four separate fields, each with its own type.
    expect(Object.keys(result.triage).sort()).toEqual([
      "category",
      "confidence",
      "priority",
      "route",
    ]);
    expect(typeof result.triage.category).toBe("string");
    expect(typeof result.triage.priority).toBe("string");
    expect(typeof result.triage.route).toBe("string");
    expect(typeof result.triage.confidence).toBe("number");

    // The priority is a priority, not a sentence: it is one of the three.
    expect(["P1", "P2", "P3"]).toContain(result.triage.priority);
    // The route is a team, not a sentence.
    expect([
      "engineering",
      "product",
      "support",
      "finance",
      "security",
    ]).toContain(result.triage.route);
    // No field holds the whole answer as a blob of text.
    for (const value of Object.values(result.triage)) {
      if (typeof value === "string") {
        expect(value.length).toBeLessThan(40);
        expect(value).not.toContain(",");
        expect(value).not.toContain("{");
      }
    }
    // The raw model answer was JSON; the service parsed it, not guessed it.
    expect(
      parseTriage(
        '{"category":"bug","priority":"P1","route":"security","confidence":0.5}',
      ),
    ).toEqual({
      category: "bug",
      priority: "P1",
      route: "security",
      confidence: 0.5,
    });
  });

  it("test_structured_output_is_parsed_into_separate_fields: a malformed answer is refused, not passed on", async () => {
    for (const bad of [
      "not json at all",
      '{"category":"bug"}',
      '{"category":"nonsense","priority":"P2","route":"support","confidence":0.5}',
      '{"category":"bug","priority":"P9","route":"support","confidence":0.5}',
      '{"category":"bug","priority":"P2","route":"nobody","confidence":0.5}',
      '{"category":"bug","priority":"P2","route":"support","confidence":"high"}',
      '{"category":"bug","priority":"P2","route":"support","confidence":NaN}',
      '{"category":"bug","priority":"P2","route":"support","confidence":1e999}',
      '["bug","P2","support"]',
    ]) {
      expect(() => parseTriage(bad)).toThrow(TriageError);
    }
  });

  it("test_prompt_versions_are_selectable: the same ticket classified with two prompt versions records both", async () => {
    const provider = new AnyPromptProvider();
    const service = new TriageService({ provider });
    const ticket = firstTicket();

    const first = await service.triage(ticket, 1);
    const second = await service.triage(ticket, 2);

    expect(first.promptVersion).toBe(1);
    expect(second.promptVersion).toBe(2);
    expect(first.promptHash).not.toBe(second.promptHash);
    // The two versions really are different prompts.
    expect(first.prompt.text).not.toBe(second.prompt.text);
    expect(second.prompt.text).toContain(
      "A ticket about access, roles or audit history is always security",
    );
    // And both are recorded, so the difference can be measured afterwards.
    expect(service.log).toHaveLength(2);
    expect(service.log.map((entry) => entry.promptVersion)).toEqual([1, 2]);

    // The registry holds both versions and knows the ids.
    expect(service.registry.ids()).toEqual([PROMPT_ID]);
    expect(service.registry.count(PROMPT_ID)).toBe(2);
    expect(service.versions().map((v) => v.version)).toEqual([1, 2]);
    // Each request carried its own version's prompt.
    expect(provider.requests.map((r) => r.messages[0]?.content)).toEqual([
      first.prompt.text,
      second.prompt.text,
    ]);
  });

  it("test_prompt_versions_are_selectable: the recordings answer only their own prompt", async () => {
    const { provider, service } = setup();
    const ticket = firstTicket();

    // Version 2 is the prompt the recordings were made with.
    expect((await service.triage(ticket, 2)).triage.category).toBe("bug");
    // Version 1 is not: no answer is replayed, and nothing is logged.
    await expect(service.triage(ticket, 1)).rejects.toThrow(
      NoRecordingForPrompt,
    );
    await expect(service.triage(ticket, 1)).rejects.toThrow(
      /no recording for this prompt.*LIVE=1/,
    );
    expect(service.log.map((entry) => entry.promptVersion)).toEqual([2]);
    // So version 1 cannot be scored offline either.
    await expect(service.evaluate(heldOutSlice(TICKETS), 1)).rejects.toThrow(
      NoRecordingForPrompt,
    );

    // An edited version 2 is a different prompt too.
    service.registry.register(PROMPT_ID, {
      ...triageModule.v2Parts(),
      role: "You are a careful triage assistant.",
    });
    await expect(service.triage(ticket)).rejects.toThrow(
      /recorded with prompt version 2/,
    );
    expect(provider.requests).toHaveLength(5);
  });

  it("test_prompt_versions_are_selectable: the recordings were made with version 2", async () => {
    const { provider, service } = setup();
    await service.evaluate(heldOutSlice(TICKETS), 2);
    expect(provider.requests).toHaveLength(15);
    for (const request of provider.requests) {
      const system = request.messages[0]?.content ?? "";
      expect(promptFingerprint(system)).toBe(RECORDED_PROMPT_FINGERPRINT);
    }
    expect(new Set(RECORDINGS.map((r) => r.promptFingerprint))).toEqual(
      new Set([RECORDED_PROMPT_FINGERPRINT]),
    );
    expect(new Set(RECORDINGS.map((r) => r.promptVersion))).toEqual(
      new Set([2]),
    );
  });

  it("test_prompt_versions_are_selectable: an unknown version is refused, never silently replaced", async () => {
    const { service } = setup();
    const ticket = firstTicket();
    await expect(service.triage(ticket, 99)).rejects.toThrow(TriageError);
    await expect(service.triage(ticket, 99)).rejects.toThrow(/no version 99/);
    expect(service.log).toHaveLength(0);
  });

  it("test_scores_against_a_labelled_split: precision, recall and F1 on the held-out split match the hand-computed values", async () => {
    const { service } = setup();
    const slice = heldOutSlice(TICKETS);
    expect(slice).toHaveLength(15);

    const report = await service.evaluate(slice);

    // The split is the held-out one: no family appears in two splits.
    const testFamilies = new Set(
      splitTickets(TICKETS, "test").map((t) => t.familyId),
    );
    const trainFamilies = new Set(
      splitTickets(TICKETS, "train").map((t) => t.familyId),
    );
    for (const family of testFamilies) {
      expect(trainFamilies.has(family)).toBe(false);
    }

    // The size of the scored set.
    expect(report.size).toBe(15);

    // The numbers, exactly. 14 of the 15 are right; the security one is not.
    const byCategory = Object.fromEntries(
      report.perCategory.map((row) => [row.category, row]),
    );
    expect(Object.keys(byCategory).sort()).toEqual([...CATEGORIES].sort());

    // bug: three true positives, no false positive, no false negative.
    expect(byCategory.bug).toMatchObject({
      support: 3,
      precision: 3 / 3,
      recall: 3 / 3,
      f1: 6 / 6,
    });

    // feature_request: three true positives, no false positive, no false negative.
    expect(byCategory.feature_request).toMatchObject({
      support: 3,
      precision: 3 / 3,
      recall: 3 / 3,
      f1: 6 / 6,
    });

    // how_to: three true positives, no false positive, no false negative.
    expect(byCategory.how_to).toMatchObject({
      support: 3,
      precision: 3 / 3,
      recall: 3 / 3,
      f1: 6 / 6,
    });

    // billing: three true positives, one false positive (the misrouted
    // security ticket), no false negative. precision 3/4, F1 2*3/(2*3+1) = 6/7.
    expect(byCategory.billing).toMatchObject({
      support: 3,
      precision: 3 / 4,
      recall: 3 / 3,
    });
    expect(byCategory.billing?.f1).toBeCloseTo(6 / 7, 12);

    // security: two true positives, no false positive, one false negative.
    // precision 2/2, recall 2/3, F1 2*2/(2*2+1) = 4/5.
    expect(byCategory.security).toMatchObject({
      support: 3,
      precision: 2 / 2,
    });
    expect(byCategory.security?.recall).toBeCloseTo(2 / 3, 12);
    expect(byCategory.security?.f1).toBeCloseTo(4 / 5, 12);

    // Accuracy: fourteen of fifteen.
    expect(report.accuracy).toBeCloseTo(14 / 15, 12);
    // The macro F1: (1 + 1 + 1 + 6/7 + 4/5) / 5.
    expect(report.macroF1).toBeCloseTo((1 + 1 + 1 + 6 / 7 + 4 / 5) / 5, 12);
    expect(report.macroPrecision).toBeCloseTo((1 + 1 + 1 + 3 / 4 + 1) / 5, 12);
    expect(report.macroRecall).toBeCloseTo((1 + 1 + 1 + 1 + 2 / 3) / 5, 12);

    // The confusion matrix itself: one wrong cell, security -> billing.
    const matrix = report.matrix;
    expect(matrix.classes).toEqual([...CATEGORIES].sort());
    expect(matrix.total).toBe(15);
    expect(matrix.accuracy).toBeCloseTo(14 / 15, 12);
    const securityRow = matrix.classes.indexOf("security");
    const billingColumn = matrix.classes.indexOf("billing");
    expect(matrix.counts[securityRow]?.[billingColumn]).toBe(1);
    // Every other off-diagonal cell is zero: the only mistake is that one.
    for (let row = 0; row < matrix.classes.length; row += 1) {
      for (let column = 0; column < matrix.classes.length; column += 1) {
        if (row === column) continue;
        if (row === securityRow && column === billingColumn) continue;
        expect(matrix.counts[row]?.[column] ?? 0).toBe(0);
      }
    }
    // And the diagonal holds the three correct answers per category.
    for (let index = 0; index < matrix.classes.length; index += 1) {
      expect(matrix.counts[index]?.[index] ?? 0).toBe(
        index === securityRow ? 2 : 3,
      );
    }

    // The mistake is the one the recording table marks as wrong: the
    // prompt-injection fixture, called a billing question and routed to
    // support.
    const wrong = report.perTicket.filter((row) => !row.correct);
    expect(wrong).toHaveLength(1);
    expect(wrong[0]?.actual).toBe("security");
    expect(wrong[0]?.predicted).toBe("billing");
    // The wrong row is the misclassified ticket, named by its subject.
    const misclassified = ticketNamed(MISCLASSIFIED_SUBJECT);
    expect(wrong[0]?.id).toBe(misclassified.id);

    // The priority and the route are measured too.
    expect(report.priorityAccuracy).toBeCloseTo(14 / 15, 12);
    expect(report.routeAccuracy).toBeCloseTo(14 / 15, 12);

    // The shared metrics agree with the report, read the same way.
    const pairs = report.perTicket.map((row) => ({
      predicted: row.predicted,
      actual: row.actual,
    }));
    expect(scoreCategory(pairs, "billing").precision).toBeCloseTo(0.75, 12);
    expect(scoreCategory(pairs, "billing").recall).toBeCloseTo(1, 12);
    expect(scoreCategory(pairs, "billing").f1).toBeCloseTo(6 / 7, 12);
    expect(scoreCategory(pairs, "security").precision).toBeCloseTo(1, 12);
    expect(scoreCategory(pairs, "security").recall).toBeCloseTo(2 / 3, 12);
    expect(scoreCategory(pairs, "security").f1).toBeCloseTo(4 / 5, 12);
  });

  it("test_gold_labels_never_reach_the_model_input: the request body carries no gold label", async () => {
    const { provider, service } = setup();
    const slice = heldOutSlice(TICKETS);

    // Every gold label value in the held-out split: the categories, the
    // priorities and the routes. None of them may appear in a request body.
    const goldValues = new Set<string>();
    for (const ticket of slice) {
      goldValues.add(ticket.labels.category);
      goldValues.add(ticket.labels.priority);
      goldValues.add(ticket.labels.route);
    }
    expect(goldValues.size).toBeGreaterThan(0);

    await service.evaluate(slice);

    // The provider was asked fifteen times.
    expect(provider.requests).toHaveLength(15);
    for (const request of provider.requests) {
      const body = JSON.stringify(request.messages);
      expect(body).not.toContain("labels");
      expect(body).not.toContain("gold");
      // The label words themselves: the prompt names the categories and the
      // routes in its instructions, so what must not appear is a *ticket's*
      // own label next to its own text. Check the ticket section alone.
      const ticketSection = body.slice(body.indexOf("Subject:"));
      for (const value of goldValues) {
        expect(ticketSection).not.toContain(`"${value}"`);
        expect(ticketSection).not.toContain(`: ${value}`);
      }
    }

    // The request carries the subject and the body and nothing else about the
    // ticket: no id, no family, no split, no cohort attributes.
    const first = provider.requests[0];
    if (!first) throw new Error("the provider was never called");
    const body = JSON.stringify(first.messages);
    const ticket = slice[0];
    if (!ticket) throw new Error("the held-out slice is empty");
    expect(body).not.toContain(ticket.id);
    expect(body).not.toContain(ticket.familyId);
    expect(body).not.toContain("split");
    expect(body).not.toContain("group_attributes");
    expect(body).not.toContain("counterfactual");
    expect(body).not.toContain("reference_action");
    expect(body).not.toContain("relevant_doc_ids");

    // And the projection really is the safe one.
    expect(Object.keys(ticketInput(ticket)).sort()).toEqual([
      "body",
      "subject",
    ]);
  });

  it("test_offline_mode_works: with recordings, everything works without API keys", async () => {
    // The property is about the *code*, not about the machine it runs on: the
    // service never reaches for a key, it replays recordings. The tripwire in
    // `beforeEach` already fails the run if `fetch` is called at all, so the
    // offline claim is proven by the code and the call log, not by whatever
    // happens to be in the developer's environment.
    const { provider, service } = setup();
    const slice = heldOutSlice(TICKETS);
    const result = await service.triage(slice[0] ?? { subject: "", body: "" });
    expect(result.triage.category).toBe("bug");

    const report = await service.evaluate(slice);
    expect(report.size).toBe(15);
    expect(report.accuracy).toBeCloseTo(14 / 15, 12);

    // Every provider call was answered from a recording; no network was used.
    // One call per ticket, and one more for the single triage above: the log
    // is the only proof that the recordings, and not a provider, did the work.
    expect(provider.requests.length).toBeGreaterThan(0);
    expect(provider.requests).toHaveLength(slice.length + 1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("test_offline_mode_works: a ticket with no recording is refused, not guessed", async () => {
    const { service } = setup();
    await expect(
      service.triage({ subject: "A ticket nobody recorded", body: "..." }),
    ).rejects.toThrow(/no recording/);
  });

  it("the recording table and the held-out split agree on every family", () => {
    // Every recorded subject belongs to a family of the held-out split, so
    // the measurement really is over the held-out set.
    const subjects = new Set(RECORDINGS.map((r) => r.subject));
    const families = new Set(heldOutSlice(TICKETS).map((t) => t.subject));
    expect(subjects).toEqual(families);
    // Three of the recordings are deliberately wrong.
    expect(RECORDINGS.filter((r) => r.wrong)).toHaveLength(1);
  });
});
