/**
 * Project C's top-level acceptance test.
 *
 * `projects/c-docs-qa/tests/acceptance.test.ts` is the suite `pnpm project C`
 * runs: it loads the **starter** or the **solution**, whichever the runner
 * picks. This file is the other half of the plan's file list, and it has a
 * different job.
 *
 * ## What this file is for
 *
 * It is a **self-contained** runner: it imports the reference solution
 * directly, so it needs no `BOOK_TARGET` and no runner. It answers one
 * question the plan asks about the finished project rather than about the
 * student's work:
 *
 * - the eight backend acceptance tests are named exactly as the plan names
 *   them, and each of them is present in the project suite;
 * - the two browser-facing tests, `test_accessibility` and `test_responsive`,
 *   are proved by `tools/site-tests/tests/project-c.spec.ts`, and this file
 *   checks that the spec really carries them.
 *
 * So the file is the plan's checklist, made executable: if a test is renamed
 * or dropped, this file fails.
 *
 * It runs offline. Nothing here calls the network, and the global `fetch` is
 * replaced with a tripwire for the whole file.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as DocumentsModule from "./c-docs-qa/solution/documents.ts";
import type * as ProviderModule from "./c-docs-qa/solution/provider.ts";
import type * as ServiceModule from "./c-docs-qa/solution/service.ts";

const documentsModule: typeof DocumentsModule = await import(
  "./c-docs-qa/solution/documents.ts"
);
const providerModule: typeof ProviderModule = await import(
  "./c-docs-qa/solution/provider.ts"
);
const serviceModule: typeof ServiceModule = await import(
  "./c-docs-qa/solution/service.ts"
);

const {
  loadDocuments,
  loadUsers,
  loadQuestions,
  loadAclCases,
  extractPdfText,
  PDF_DOCUMENT_IDS,
} = documentsModule;
const { RecordedProvider, RECORDINGS } = providerModule;
const { DocsQaService, DocsQaError } = serviceModule;

/**
 * The eight backend acceptance tests, named exactly as the plan names them.
 *
 * The names are the contract between the plan and the suites. The browser
 * tests are the ninth and tenth, and they live in the Playwright spec.
 */
const BACKEND_TEST_NAMES = [
  "test_answers_a_question_offline",
  "test_cites_the_relevant_document",
  "test_a_document_the_user_may_not_see_is_never_retrieved",
  "test_every_acl_case_is_honoured",
  "test_the_recommender_suggests_related_articles",
  "test_the_recommender_respects_access_control",
  "test_the_gold_answer_never_reaches_the_model_input",
  "test_offline_mode_works",
] as const;

/** The two browser-facing tests, proved by the Playwright spec. */
const BROWSER_TEST_NAMES = ["test_accessibility", "test_responsive"] as const;

/** The project suite's source, read to check the names are really there. */
const PROJECT_SUITE = new URL(
  "./c-docs-qa/tests/acceptance.test.ts",
  import.meta.url,
);

/** The Playwright spec's source, read to check the browser tests are there. */
const SITE_SPEC = new URL(
  "../../../tools/site-tests/tests/project-c.spec.ts",
  import.meta.url,
);

beforeAll(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("the network was called during an offline test");
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("Project C acceptance", () => {
  it("the project suite carries every backend test the plan names", () => {
    const source = readFileSync(PROJECT_SUITE, "utf8");
    for (const name of BACKEND_TEST_NAMES) {
      expect(source, `the project suite must carry ${name}`).toContain(name);
    }
  });

  it("the browser spec carries test_accessibility and test_responsive", () => {
    const source = readFileSync(SITE_SPEC, "utf8");
    for (const name of BROWSER_TEST_NAMES) {
      expect(source, `the browser spec must carry ${name}`).toContain(name);
    }
  });

  it("the solution answers a recorded question with its citation", async () => {
    const provider = new RecordedProvider();
    const service = new DocsQaService({ provider });
    const user = loadUsers().find((u) => u.id === "kestrel-platform-reader");
    if (!user) throw new Error("no user named kestrel-platform-reader");
    const question = loadQuestions().find((q) => q.id === "KES-QUESTION-001");
    if (!question) throw new Error("no question named KES-QUESTION-001");

    const result = await service.answer(question.text, user);

    expect(result.answer).toContain("Relay delivers webhooks");
    expect(result.citations[0]?.documentId).toBe("KES-DOC-001");
    expect(result.citations[0]?.chunkId).toBe("KES-DOC-001-0");
  });

  it("the solution never puts a denied document in the request", async () => {
    const provider = new RecordedProvider();
    const service = new DocsQaService({ provider });
    // A platform reader asks a question whose answer is in a security document.
    const reader = loadUsers().find((u) => u.id === "kestrel-platform-reader");
    if (!reader) throw new Error("no user named kestrel-platform-reader");
    const question = loadQuestions().find((q) => q.id === "KES-QUESTION-067");
    if (!question) throw new Error("no question named KES-QUESTION-067");

    await service.answer(question.text, reader);

    expect(provider.requests).toHaveLength(1);
    expect(JSON.stringify(provider.requests)).not.toContain("KES-DOC-035");
  });

  it("the solution asks no model for a reader who may read nothing", async () => {
    const provider = new RecordedProvider();
    const service = new DocsQaService({ provider });
    const guest = loadUsers().find((u) => u.id === "kestrel-platform-guest");
    if (!guest) throw new Error("no user named kestrel-platform-guest");
    const question = loadQuestions().find((q) => q.id === "KES-QUESTION-001");
    if (!question) throw new Error("no question named KES-QUESTION-001");

    const result = await service.answer(question.text, guest);

    expect(result.answer).toBe(serviceModule.NO_ANSWER);
    expect(result.citations).toEqual([]);
    expect(provider.requests).toHaveLength(0);
  });

  it("the solution honours every access-control case", () => {
    const service = new DocsQaService({ provider: new RecordedProvider() });
    const users = new Map(loadUsers().map((user) => [user.id, user]));
    const documents = new Map(
      loadDocuments().map((document) => [document.id, document]),
    );
    const cases = loadAclCases();
    expect(cases).toHaveLength(400);

    for (const aclCase of cases) {
      const user = users.get(aclCase.userId);
      if (!user) throw new Error(`no user named ${aclCase.userId}`);
      const document = documents.get(aclCase.docId);
      if (!document) throw new Error(`no document named ${aclCase.docId}`);
      expect(
        service.mayRead(user, document),
        `${aclCase.id}: ${aclCase.reason} for ${aclCase.userId} on ${aclCase.docId}`,
      ).toBe(aclCase.expectedAllow);
    }
  });

  it("the solution reads both the Markdown documents and the PDFs", () => {
    const documents = loadDocuments();
    expect(documents).toHaveLength(40);
    expect(PDF_DOCUMENT_IDS.length).toBeGreaterThan(0);
    for (const id of PDF_DOCUMENT_IDS) {
      const document = documents.find((doc) => doc.id === id);
      if (!document) throw new Error(`no document named ${id}`);
      expect(document.textSource).toBe("pdf");
      expect(document.text.length).toBeGreaterThan(200);
    }
    const bytes = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj\n<< /Length 24 >>\nstream\nBT (Hello PDF) Tj ET\nendstream\nendobj\n",
    );
    expect(extractPdfText(bytes)).toContain("Hello PDF");
  });

  it("the recorded provider refuses a question it was not given", async () => {
    const provider = new RecordedProvider();
    const service = new DocsQaService({ provider });
    const user = loadUsers().find((u) => u.id === "kestrel-platform-reader");
    if (!user) throw new Error("no user named kestrel-platform-reader");
    await expect(
      service.answer("A question nobody recorded", user),
    ).rejects.toThrow(DocsQaError);
    expect(RECORDINGS.length).toBeGreaterThan(0);
  });
});
