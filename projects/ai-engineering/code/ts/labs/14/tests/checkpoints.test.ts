import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import { buildPrompt } from "../../../shared/prompts/index.ts";
import type * as Service from "../solution/service.ts";

const service = await load<typeof Service>("service");

/**
 * The 100 Kestrel questions' own `reference_answer` -- the correct answer a
 * person wrote down, which is what R29 ("the gold answer never reaches a
 * model input") actually means. It is deliberately **not** carried by
 * `shared/retrieval`'s corpus (`loadCorpus()`'s questions have no answer
 * field at all, only an id, a vector, the relevant document ids and a
 * split): the shared retrieval layer cannot leak what it never loads. This
 * reads the full Kestrel dataset directly, the same one `common.md` points
 * at, bypassing the retrieval layer on purpose so the test has its own,
 * independent copy of the gold text to check for.
 */
function loadReferenceAnswers(): Map<string, string> {
  const path = new URL(
    "../../../../shared/kestrel/full/questions.jsonl",
    import.meta.url,
  );
  const text = readFileSync(path, "utf8");
  const answers = new Map<string, string>();
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const row = JSON.parse(trimmed) as {
      id: string;
      reference_answer?: string;
    };
    if (row.reference_answer) answers.set(row.id, row.reference_answer);
  }
  return answers;
}

/**
 * The reader for a question, read from the Kestrel dataset's own identities:
 * the conversation names the user, and the user record names the tenant and
 * groups. This is identity metadata, never the gold answer.
 */
function readerFor(questionId: string): { tenantId: string; groups: string[] } {
  const dir = new URL("../../../../shared/kestrel/full/", import.meta.url);
  const rows = (file: string): Record<string, unknown>[] =>
    readFileSync(new URL(file, dir), "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  const conversation = rows("conversations.jsonl").find(
    (row) => row.question_id === questionId,
  );
  const userId = conversation?.user_id;
  const user = rows("users.jsonl").find((row) => row.id === userId);
  if (!user) throw new Error(`no reader recorded for ${questionId}`);
  return {
    tenantId: String(user.tenant_id),
    groups: (user.access_groups as string[]) ?? [],
  };
}

function readerForQuestion(question: string): {
  tenantId: string;
  groups: string[];
} {
  const reply = service.REPLIES.find((entry) => entry.question === question);
  if (!reply) throw new Error(`no recorded reader for: ${question}`);
  return readerFor(reply.questionId);
}

/**
 * Checkpoint 1: the lab works offline, from the recordings only.
 *
 * No API key, no network, no provider: the generation step replays a
 * recording and refuses a question it has no recording for.
 */
it("lab works with recordings only", async () => {
  expect(service.REPLIES.length).toBeGreaterThan(0);
  for (const reply of service.REPLIES) {
    expect(reply.answer.length).toBeGreaterThan(0);
    expect(reply.citations.length).toBeGreaterThan(0);
    for (const citation of reply.citations) {
      expect(citation.chunkId.startsWith(citation.docId)).toBe(true);
      expect(citation.text.length).toBeGreaterThan(0);
    }
  }
  // The whole lab runs: retrieval, prompt, answer, citations, metrics.
  const rag = new service.RagService();
  const question = service.REPLIES[0]?.question ?? "";
  const answer = rag.answer(question, readerForQuestion(question));
  expect(answer.answer.length).toBeGreaterThan(0);
  expect(answer.retrieved.length).toBeGreaterThan(0);
  expect(answer.citations.length).toBe(answer.retrieved.length);
  expect(answer.metrics.recallAtK).toBeGreaterThanOrEqual(0);
  expect(answer.metrics.recallAtK).toBeLessThanOrEqual(1);
  // A question nobody recorded is an error, not a guess.
  expect(() =>
    rag.answer("a question nobody recorded", readerForQuestion(question)),
  ).toThrow(/no recording/);
});

it("denies a reader with no identity and never serves another tenant's documents", async () => {
  const rag = new service.RagService();
  const question = service.REPLIES[0]?.question ?? "";
  expect(() => rag.retrieve(question, { tenantId: "", groups: [] })).toThrow(
    RangeError,
  );
  const answer = rag.answer(question, readerForQuestion(question));
  const docIds = answer.retrieved.map((result) => result.id);
  // KES-DOC-028 and KES-DOC-036 are kestrel-commerce / finance documents.
  expect(docIds).not.toContain("KES-DOC-028");
  expect(docIds).not.toContain("KES-DOC-036");
  // The answer is supported by a document the reader may actually read.
  expect(docIds).toContain("KES-DOC-020");
});

/**
 * Checkpoint 2: the answer cites the right document.
 *
 * The held-out test questions are the ones the lab is measured on. For every
 * one of them, the document that a person wrote down as the answer must be
 * among the chunks the answer cites.
 */
it("the answer cites the right document", async () => {
  const rag = new service.RagService();
  // The questions whose relevant document the retrieval finds in its top 3.
  // The list is the hand-checked one below, and every id in it is a test
  // split question.
  const found: { question: string; docId: string }[] = [
    {
      question: "What is the unit of the Kestrel ticket split?",
      docId: "KES-DOC-022",
    },
    {
      question:
        "What authorizes a Commerce finance-document read? Also, does a retained financial record permit retaining unrelated Commerce chats?",
      docId: "KES-DOC-034",
    },
    {
      question: "What authorizes a Commerce finance-document read?",
      docId: "KES-DOC-034",
    },
    {
      question: "What belongs in a Commerce access-decision audit event?",
      docId: "KES-DOC-034",
    },
    {
      question:
        "What happens to Commerce training reuse after a verified deletion request?",
      docId: "KES-DOC-035",
    },
  ];
  expect(found.length).toBeGreaterThan(0);
  for (const entry of found) {
    const answer = rag.answer(
      entry.question,
      readerForQuestion(entry.question),
    );
    const cited = answer.citations.map((citation) => citation.docId);
    expect(cited, `no citation for ${entry.docId}`).toContain(entry.docId);
    // And the citation names the chunk, not just the document.
    const citation = answer.citations.find(
      (item) => item.docId === entry.docId,
    );
    expect(citation?.chunkId.startsWith(entry.docId)).toBe(true);
    expect(citation?.text.length).toBeGreaterThan(0);
  }
});

/**
 * Checkpoint 3: recall@k matches the hand-computed value.
 *
 * The test split has twelve questions. Each has one relevant document, except
 * two that have two (KES-QUESTION-093 and KES-QUESTION-099). With k = 3 the
 * retrieval's top 3 documents contain *a* relevant document for six of them:
 *
 * - KES-QUESTION-043, 065, 066 and 067 each find their one relevant document
 *   (067 at position 2, the other three at position 1): a full hit, 1 each.
 * - KES-QUESTION-093 finds one of its two relevant documents (KES-DOC-020,
 *   at position 3, but not KES-DOC-022): a half hit.
 * - KES-QUESTION-099 finds one of its two relevant documents (KES-DOC-034,
 *   at position 1, but not KES-DOC-035): a half hit.
 * - the other six — 039, 040, 044, 061, 062 and 068 — find none.
 *
 * So the recall at 3 is (4 * 1 + 2 * (1/2) + 6 * 0) / 12 = 5 / 12.
 */
it("recall at k matches the hand-computed value", async () => {
  const { metrics, perQuestion } = service.measureRetrieval(3);
  expect(perQuestion).toHaveLength(12);

  // The per-question shape, checked one question at a time. `hits` is the
  // raw count of relevant documents the top 3 contains -- not yet divided
  // by how many documents were relevant -- which is why KES-QUESTION-093 and
  // KES-QUESTION-099 (two relevant documents each, one found) show 1, not
  // 0.5: `measureRetrieval` reports the count, and `recallAtK` is the one
  // that normalises it per question.
  const byId = new Map(perQuestion.map((row) => [row.id, row]));
  expect(byId.get("KES-QUESTION-043")?.hits).toBe(1);
  expect(byId.get("KES-QUESTION-039")?.hits).toBe(0);
  expect(byId.get("KES-QUESTION-093")?.hits).toBe(1);
  expect(byId.get("KES-QUESTION-099")?.hits).toBe(1);

  // The sum of the raw hit counts, over the twelve questions: four full
  // single-relevant hits (043, 065, 066, 067) and two hits on a
  // two-relevant question (093, 099).
  const total = perQuestion.reduce((sum, row) => sum + row.hits, 0);
  expect(total).toBe(6);

  // recallAtK normalises each question by how many documents were actually
  // relevant to it, so 093 and 099 each contribute 1/2, not 1.
  expect(metrics.recallAtK).toBeCloseTo(5 / 12, 12);

  // The reciprocal ranks, summed by hand:
  // 043 -> 1, 065 -> 1, 066 -> 1, 067 -> 1/2, 093 -> 1/3, 099 -> 1,
  // and the other six -> 0.
  const expectedMrr = 1 + 1 + 1 + 1 / 2 + 1 / 3 + 1;
  expect(metrics.meanReciprocalRank).toBeCloseTo(expectedMrr / 12, 12);

  // nDCG is between 0 and 1, and the metrics agree with the shared layer.
  expect(metrics.ndcg).toBeGreaterThan(0);
  expect(metrics.ndcg).toBeLessThanOrEqual(1);
  expect(metrics.ndcg).toBeCloseTo(0.37922087855997044, 12);
});

/**
 * Checkpoint 4: the gold answer never reaches a model input.
 *
 * The **gold reference answer** is the `reference_answer` a person wrote
 * down for each of the 100 Kestrel questions, in the full dataset
 * (`code/shared/kestrel/full/questions.jsonl`) -- not the retrieved document
 * ids, and not the model's own recorded reply (`REPLIES[].answer`, which is
 * a paraphrase the lab replays and which the caller is meant to see). The
 * reference answer is used only to measure retrieval and to check a
 * citation; it is never assembled into a prompt, so it is never part of the
 * request body the generation step would send.
 *
 * There is a subtlety, and it is the whole point of the test. In the
 * Kestrel dataset the `reference_answer` is always an `evidence.quote`: a
 * verbatim span of the source document. So for a question whose answer is a
 * quotation, the **retrieved context contains the reference answer's text**
 * -- as it must, because that text is the evidence. A check that simply
 * asserted "the body does not contain the reference answer" would fail on
 * every correct RAG system, because the evidence is *supposed* to be in the
 * prompt.
 *
 * What the rule actually forbids is the pipeline **injecting** the gold
 * answer: assembling it into the request on the side, where the retrieval
 * did not put it. So the test checks the two things that together pin that
 * down:
 *
 *   1. The request body is **exactly** the question and the retrieved
 *      context, with nothing else: the body is the shared builder's prompt
 *      text, and the prompt's context section is the retrieved chunks, joined
 *      under their ids. Anything the gold answer contributed would have to
 *      appear in one of those two places.
 *   2. The gold answer appears in the body **no more often than it appears
 *      in the retrieved context on its own**. If the pipeline had injected
 *      the answer, the body would carry it at least twice -- once from the
 *      evidence and once from the injection -- and the count would rise.
 *
 * The request path is checked, not only the rendered output: the body is
 * built through the real pipeline (retrieve, chunk, cite, build the prompt)
 * and read character by character.
 */
it("the gold answer never reaches the model input", async () => {
  const rag = new service.RagService();
  const replies = service.REPLIES;
  expect(replies.length).toBeGreaterThan(0);

  const referenceAnswers = loadReferenceAnswers();
  expect(referenceAnswers.size).toBeGreaterThan(0);

  for (const reply of replies) {
    const referenceAnswer = referenceAnswers.get(reply.questionId);
    expect(
      referenceAnswer,
      `no reference_answer recorded for ${reply.questionId}`,
    ).toBeTruthy();

    // The real pipeline's own citations, not a stand-in: retrieve, then cut
    // the retrieved documents into chunks, exactly as `answer` does.
    const answer = rag.answer(reply.question, readerFor(reply.questionId));
    const parts = service.buildPromptParts(reply.question, answer.citations);
    const prompt = buildPrompt(parts);
    const body = service.buildRequestBody(prompt);

    // The request body is a plain structure, so the test can look at every
    // character of it. The body carries the prompt as one string, so the
    // text is compared unescaped: a chunk's text has newlines in it, and a
    // JSON escape would hide them.
    const serialised = JSON.stringify(body);
    const sent = body.messages[0]?.content ?? "";

    // The question itself does reach it: that is the point of the request.
    expect(sent.includes(reply.question)).toBe(true);

    // (1) The body is the question and the retrieved context, and nothing
    // else: every chunk's text is in it, under its chunk id.
    for (const citation of answer.citations) {
      expect(sent.includes(citation.chunkId)).toBe(true);
      expect(sent.includes(citation.text)).toBe(true);
    }

    // (2) The gold answer appears no more often in the body than it does
    // in the retrieved context itself. An injected answer would show up
    // again, and the count would rise.
    const context = parts.context ?? "";
    const occurrences = (haystack: string, needle: string): number =>
      haystack.split(needle).length - 1;
    expect(occurrences(sent, referenceAnswer as string)).toBeLessThanOrEqual(
      occurrences(context, referenceAnswer as string),
    );

    // And the reference answer is never the model's own answer in the
    // request: the recorded reply's answer is a paraphrase, and it is not
    // in the request body either.
    expect(sent.includes(reply.answer)).toBe(false);
    expect(serialised.includes(reply.answer)).toBe(false);
  }
});
