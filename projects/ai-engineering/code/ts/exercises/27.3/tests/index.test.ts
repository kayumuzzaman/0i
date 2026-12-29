import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const ex = await load<typeof ExModule>("index");

// The tickets and replies are written for the tests; the replies stand for a
// teacher's typical mistakes and are not model output.
const GOOD = '{"category":"bug","priority":"P2","route":"engineering"}';
const BUG = { category: "bug", priority: "P2", route: "engineering" };

function ticket(
  id: string,
  split = "train",
  body?: string,
  labels: ExModule.Labels | null = BUG,
): ExModule.Ticket {
  const row: ExModule.Ticket = {
    id,
    split,
    subject: `Subject ${id}`,
    body: body ?? `Body of ${id}.`,
  };
  if (labels) row.labels = labels;
  return row;
}

const reasons = (r: ExModule.DistillationSet) =>
  Object.fromEntries(r.dropped.map((d) => [d.id, d.reason]));

describe("Exercise 27.3: build a response-distillation set", () => {
  it("turns a good reply into one prompt-completion record", () => {
    const result = ex.buildDistillationSet(
      [ticket("T1")],
      [{ ticketId: "T1", text: GOOD }],
    );
    expect(result.dropped).toEqual([]);
    expect(result.kept).toHaveLength(1);
    const record = result.kept[0]!;
    expect(record.prompt.map((m) => m.role)).toEqual(["system", "user"]);
    expect(record.prompt[1]!.content).toBe(
      "Subject: Subject T1\n\nBody of T1.",
    );
    expect(record.completion).toEqual([{ role: "assistant", content: GOOD }]);
  });

  it("drops fences and sentences around the JSON as format", () => {
    const replies = [
      { ticketId: "T1", text: `\`\`\`json\n${GOOD}\n\`\`\`` },
      { ticketId: "T2", text: `Here you go: ${GOOD}` },
    ];
    const result = ex.buildDistillationSet(
      [ticket("T1"), ticket("T2")],
      replies,
    );
    expect(reasons(result)).toEqual({ T1: "format", T2: "format" });
  });

  it("drops unknown keys and values as labels", () => {
    const replies = [
      {
        ticketId: "T1",
        text: '{"category":"bug","priority":"urgent","route":"engineering"}',
      },
      {
        ticketId: "T2",
        text: `${GOOD.slice(0, -1)},"reason":"looks like a bug"}`,
      },
    ];
    const result = ex.buildDistillationSet(
      [ticket("T1"), ticket("T2")],
      replies,
    );
    expect(reasons(result)).toEqual({ T1: "labels", T2: "labels" });
  });

  it("never lets a held-out ticket in, however good the reply", () => {
    const tickets = [ticket("V1", "validation"), ticket("X1", "test")];
    const replies = [
      { ticketId: "V1", text: GOOD },
      { ticketId: "X1", text: "not json" },
    ];
    expect(reasons(ex.buildDistillationSet(tickets, replies))).toEqual({
      V1: "held-out",
      X1: "held-out",
    });
  });

  it("drops a reply that contradicts the gold labels, and keeps one for an unlabelled ticket", () => {
    const tickets = [ticket("T1"), ticket("T2", "train", undefined, null)];
    const wrong = '{"category":"bug","priority":"P1","route":"engineering"}';
    const result = ex.buildDistillationSet(tickets, [
      { ticketId: "T1", text: wrong },
      { ticketId: "T2", text: wrong },
    ]);
    expect(reasons(result)).toEqual({ T1: "disagrees" });
    expect(result.kept).toHaveLength(1);
  });

  it("keeps the first good copy of a duplicate", () => {
    const tickets = [
      ticket("T1", "train", "Export is  broken."),
      ticket("T2", "train", "export is broken."),
      ticket("T3", "train", "EXPORT is broken."),
    ];
    tickets[1]!.subject = tickets[0]!.subject;
    tickets[2]!.subject = tickets[0]!.subject;
    const result = ex.buildDistillationSet(tickets, [
      { ticketId: "T1", text: "no" },
      { ticketId: "T2", text: GOOD },
      { ticketId: "T3", text: GOOD },
    ]);
    expect(reasons(result)).toEqual({ T1: "format", T3: "duplicate" });
    expect(result.kept).toHaveLength(1);
  });
});
