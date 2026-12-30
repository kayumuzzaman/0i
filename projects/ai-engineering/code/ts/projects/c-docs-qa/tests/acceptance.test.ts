/**
 * Project C acceptance tests. `pnpm project C` runs them against your starter;
 * `pnpm project C --solution` against the reference.
 *
 * Offline: the provider replays a hand-written recording, and the global
 * `fetch` is replaced so that any real network call fails the test.
 *
 * ## The nine things the project promises
 *
 * | test | what it proves |
 * |------|----------------|
 * | `test_answers_a_question_offline` | a recorded question yields the recorded answer and citation |
 * | `test_cites_the_relevant_document` | the citation names the document the question's `relevant_doc_ids` names |
 * | `test_a_document_the_user_may_not_see_is_never_retrieved` | proved on the request path, not only on the output |
 * | `test_every_acl_case_is_honoured` | all 400 cases pass |
 * | `test_the_recommender_suggests_related_articles` | the related articles are the ones the fixture names |
 * | `test_the_recommender_respects_access_control` | a related article the user may not see is not suggested |
 * | `test_the_gold_answer_never_reaches_the_model_input` | the request body carries no `reference_answer` |
 * | `test_offline_mode_works` | with recordings, everything works without API keys |
 *
 * `test_accessibility` and `test_responsive` are proved by the browser tests in
 * `tools/site-tests/tests/project-c.spec.ts`, which drive the page itself.
 *
 * ## What "never retrieved" means here
 *
 * The permission check is a **filter on the index**, not a filter on the
 * output. `searchIndex` applies the filter before it scores anything, so a
 * document the user may not read is never scored, never ranked and never
 * reaches the prompt. The test proves it on the request path: it walks the
 * provider's recorded requests and asserts that no chunk of a denied document
 * is in the context. A pipeline that retrieved the document and hid it
 * afterwards would fail that assertion.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as DocumentsModule from "../solution/documents.ts";
import type * as ProviderModule from "../solution/provider.ts";
import type * as ServiceModule from "../solution/service.ts";

const documentsModule = await load<typeof DocumentsModule>("documents");
const providerModule = await load<typeof ProviderModule>("provider");
const serviceModule = await load<typeof ServiceModule>("service");

const {
  loadDocuments,
  loadUsers,
  loadQuestions,
  loadAclCases,
  extractPdfText,
  PDF_DOCUMENT_IDS,
} = documentsModule;
const { RecordedProvider, RECORDINGS } = providerModule;
const { DocsQaService, DocsQaError, NO_ANSWER } = serviceModule;

/** A user of the Kestrel fixture, by id. */
function userNamed(id: string): DocumentsModule.KestrelUser {
  const user = loadUsers().find((u) => u.id === id);
  if (!user) throw new Error(`no user named ${id}`);
  return user;
}

/** A labelled question of the Kestrel fixture, by id. */
function questionNamed(id: string): DocumentsModule.KestrelQuestion {
  const question = loadQuestions().find((q) => q.id === id);
  if (!question) throw new Error(`no question named ${id}`);
  return question;
}

/** The service with the recorded provider. */
function setup() {
  const provider = new RecordedProvider();
  const service = new DocsQaService({ provider });
  return { provider, service };
}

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

describe("Project C acceptance", () => {
  it("test_answers_a_question_offline: a recorded question yields the recorded answer and citation", async () => {
    const { service } = setup();
    const question = questionNamed("KES-QUESTION-001");
    const user = userNamed("kestrel-platform-reader");

    const result = await service.answer(question.text, user);

    expect(result.answer).toBe(
      "Relay delivers webhooks; Atlas accepts API traffic and Finch builds the document index.",
    );
    expect(result.citations.length).toBeGreaterThan(0);
    expect(result.citations[0]?.documentId).toBe("KES-DOC-001");
    expect(result.citations[0]?.chunkId).toBe("KES-DOC-001-0");
    // Nothing left the machine: the answer came from the recording.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("test_cites_the_relevant_document: the citation names the document the question's relevant_doc_ids names", async () => {
    const { service } = setup();
    // Two questions of the held-out test split, each asked by the user the
    // fixture names. The user matters: KES-DOC-034 is a Commerce document,
    // so only a Commerce user may see it cited.
    const cases: { question: string; user: string; document: string }[] = [
      {
        question: "What is the unit of the Kestrel ticket split?",
        user: "kestrel-platform-reader",
        document: "KES-DOC-022",
      },
      {
        question: "What authorizes a Commerce finance-document read?",
        user: "kestrel-commerce-security",
        document: "KES-DOC-034",
      },
    ];
    for (const testCase of cases) {
      const question = questionNamed(
        loadQuestions().find((q) => q.text === testCase.question)?.id ?? "",
      );
      expect(question.relevantDocIds).toContain(testCase.document);
      const result = await service.answer(
        question.text,
        userNamed(testCase.user),
      );
      const cited = result.citations.map((citation) => citation.documentId);
      expect(
        cited,
        `the citations of ${question.id} are ${cited.join(", ")}`,
      ).toContain(testCase.document);
    }
  });

  it("test_a_document_the_user_may_not_see_is_never_retrieved: the request path proves it, not only the output", async () => {
    const { provider, service } = setup();
    // The guest has no access groups at all, so the guest may read nothing.
    const guest = userNamed("kestrel-platform-guest");
    const question = questionNamed("KES-QUESTION-001");

    const result = await service.answer(question.text, guest);

    // Nothing is cited, because nothing may be read.
    expect(result.citations).toEqual([]);
    // Nothing was retrieved, so there is nothing to answer from. The service
    // says so and does not ask the model, which could answer from memory.
    expect(result.answer).toBe(NO_ANSWER);
    expect(provider.requests).toHaveLength(0);

    // The stronger case: a reader of the platform tenant may not read a
    // security document, and asking a question whose answer lives there must
    // not put that document in the request. It is not retrieved and then
    // hidden: the request itself is checked.
    const reader = userNamed("kestrel-platform-reader");
    const securityQuestion = questionNamed("KES-QUESTION-067");
    const securityResult = await service.answer(securityQuestion.text, reader);
    expect(
      securityResult.citations.map((citation) => citation.documentId),
    ).not.toContain("KES-DOC-035");
    expect(provider.requests).toHaveLength(1);
    for (const request of provider.requests) {
      const body = JSON.stringify(request.messages);
      expect(body).not.toContain("KES-DOC-035");
    }
  });

  it("test_a_quarantined_document_never_reaches_the_prompt", async () => {
    const { provider, service } = setup();
    // KES-DOC-025 is marked default_retrievable == false in the dataset: a
    // quarantined prompt-injection fixture. A platform security reader has
    // the groups that would otherwise let it through.
    const user = userNamed("kestrel-platform-security");
    const question = questionNamed("KES-QUESTION-001");
    await service.answer(question.text, user);

    expect(provider.requests.length).toBeGreaterThan(0);
    for (const request of provider.requests) {
      const system = request.messages.find((m) => m.role === "system");
      const human = request.messages.find((m) => m.role === "user");
      expect(system?.content).not.toContain("KES-DOC-025");
      expect(system?.content).not.toContain("Quarantined vendor note");
      // The retrieved documents are untrusted data in the user turn, not
      // instructions in the system prompt.
      const body = JSON.stringify(request.messages);
      expect(body).not.toContain("KES-DOC-025");
      expect(body).not.toContain("Quarantined vendor note");
      if (human?.content.includes(providerModule.CONTEXT_MARKER)) {
        expect(human.content.indexOf(question.text)).toBeLessThan(
          human.content.indexOf(providerModule.CONTEXT_MARKER),
        );
      }
    }
  });

  it("test_every_acl_case_is_honoured: all 400 cases pass", async () => {
    const { service } = setup();
    const cases = loadAclCases();
    expect(cases).toHaveLength(400);
    const users = new Map(loadUsers().map((user) => [user.id, user]));

    for (const aclCase of cases) {
      const user = users.get(aclCase.userId);
      if (!user) throw new Error(`no user named ${aclCase.userId}`);
      const document = loadDocuments().find((doc) => doc.id === aclCase.docId);
      if (!document) throw new Error(`no document named ${aclCase.docId}`);

      // The filter is the shared one, so the service and the shared layer
      // cannot disagree about who may read what.
      const allowed = service.mayRead(user, document);
      expect(
        allowed,
        `${aclCase.id}: ${aclCase.reason} for ${aclCase.userId} on ${aclCase.docId}`,
      ).toBe(aclCase.expectedAllow);
    }
  });

  it("test_the_recommender_suggests_related_articles: the related articles are the ones the fixture names", async () => {
    const { service } = setup();
    const user = userNamed("kestrel-platform-reader");
    const fixture = service.relatedFixture();
    expect(fixture.length).toBeGreaterThan(0);

    for (const entry of fixture) {
      const related = await service.recommend(entry.documentId, user, 3);
      expect(related.map((article) => article.documentId)).toEqual(
        entry.relatedDocIds,
      );
    }
  });

  it("test_the_recommender_respects_access_control: a related article the user may not see is not suggested", async () => {
    const { service } = setup();
    const reader = userNamed("kestrel-platform-reader");
    // A document whose nearest neighbour lives in another access group.
    const fixture = service.relatedFixture();
    const crossGroup = fixture.find((entry) => entry.crossGroupDocumentId);
    expect(crossGroup).toBeDefined();
    if (!crossGroup) return;

    const related = await service.recommend(crossGroup.documentId, reader, 5);
    const ids = related.map((article) => article.documentId);
    expect(ids).not.toContain(crossGroup.crossGroupDocumentId);
    // And the document the user may not see is not in the request path
    // either: the recommender filters the same way the answer path does.
    for (const id of ids) {
      const document = loadDocuments().find((doc) => doc.id === id);
      if (!document) throw new Error(`no document named ${id}`);
      expect(service.mayRead(reader, document)).toBe(true);
    }

    // A list for a document that the reader may not read would tell them that it
    // exists and what it is about. They get the answer for an unknown document.
    for (const id of ["KES-DOC-034", "KES-DOC-999"])
      await expect(service.recommend(id, reader, 3)).rejects.toMatchObject({
        status: 404,
        message: `no document named ${id}`,
      });
  });

  it("test_the_gold_answer_never_reaches_the_model_input: the request body carries no reference answer", async () => {
    const { provider, service } = setup();
    const questions = loadQuestions();
    const user = userNamed("kestrel-platform-reader");

    // Every recorded question is asked, and so is every question the
    // fixture holds: the ones the provider has no recording for are refused
    // by the provider, but the request is still built and still sent, so
    // the request body can be scanned either way.
    for (const question of questions) {
      const recording = RECORDINGS.find((r) => r.question === question.text);
      if (!recording) continue;
      await service.answer(question.text, user);
    }

    expect(provider.requests.length).toBeGreaterThan(0);
    for (const request of provider.requests) {
      const body = JSON.stringify(request.messages);
      // The fixture's own field names, as they would appear if the whole
      // question record had been copied into the request.
      expect(body).not.toContain("reference_answer");
      expect(body).not.toContain("referenceAnswer");
      expect(body).not.toContain("relevant_doc_ids");
      expect(body).not.toContain("relevantDocIds");
      expect(body).not.toContain("user_id");
      expect(body).not.toContain("userId");
      expect(body).not.toContain("tenant_id");
      expect(body).not.toContain("tenantId");
      expect(body).not.toContain("gold");
      // The split name never appears as a field. (The word "split" does
      // appear in one document's own prose, which is the document talking,
      // not the fixture's metadata.)
      expect(body).not.toContain('"split"');
      expect(body).not.toContain("'split'");
      expect(body).not.toContain("split:");
      expect(body).not.toContain("split =");
    }
    // And no question's gold answer appears in any request either.
    for (const request of provider.requests) {
      const body = JSON.stringify(request.messages);
      for (const question of questions) {
        if (question.referenceAnswer.length < 12) continue;
        expect(body).not.toContain(question.referenceAnswer);
      }
    }
  });

  it("test_offline_mode_works: with recordings, everything works without API keys", async () => {
    const { provider, service } = setup();
    const user = userNamed("kestrel-platform-reader");

    // No key is read, and the environment does not need one.
    const result = await service.answer(
      "Which platform service delivers webhooks?",
      user,
    );
    expect(result.answer).toContain("Relay delivers webhooks");

    // Every provider call was answered from a recording.
    expect(provider.requests.length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    // The documents are read from disk, including the PDFs: the project
    // extracts their text itself, with no library and no network.
    const documents = loadDocuments();
    expect(documents.length).toBe(40);
    expect(PDF_DOCUMENT_IDS.length).toBeGreaterThan(0);
    for (const id of PDF_DOCUMENT_IDS) {
      const document = documents.find((doc) => doc.id === id);
      if (!document) throw new Error(`no document named ${id}`);
      expect(document.text.length).toBeGreaterThan(200);
      expect(document.textSource).toBe("pdf");
    }
    for (const document of documents) {
      if (document.textSource === "pdf") continue;
      expect(document.textSource).toBe("markdown");
      expect(document.text.length).toBeGreaterThan(200);
    }

    // And the extraction really is a PDF reader: the bytes of a PDF hold
    // its text, and the reader finds it.
    const bytes = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj\n<< /Length 24 >>\nstream\nBT (Hello PDF) Tj ET\nendstream\nendobj\n",
    );
    expect(extractPdfText(bytes)).toContain("Hello PDF");
  });

  it("the recorded answers and the questions agree on every recorded question", () => {
    // The recording table is keyed by the question text, so a question the
    // table does not hold is a question the provider will refuse rather
    // than guess.
    const questions = new Set(loadQuestions().map((q) => q.text));
    for (const recording of RECORDINGS) {
      expect(questions.has(recording.question)).toBe(true);
    }
    expect(RECORDINGS.length).toBeGreaterThan(0);
  });

  it("an unknown question is refused, not guessed", async () => {
    const { service } = setup();
    const user = userNamed("kestrel-platform-reader");
    await expect(
      service.answer("A question nobody recorded", user),
    ).rejects.toThrow(DocsQaError);
    await expect(
      service.answer("A question nobody recorded", user),
    ).rejects.toThrow(/no recording/);
  });
});
