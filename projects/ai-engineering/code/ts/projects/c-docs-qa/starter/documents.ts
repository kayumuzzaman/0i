/**
 * Project C starter: the document corpus. This file is yours.
 *
 * The corpus is mixed on purpose. Thirty-four documents are Markdown files and
 * six are PDFs, and the project reads **both**:
 *
 * - a Markdown document's text is the file, read as UTF-8;
 * - a PDF document's text is extracted from the PDF's own bytes by
 *   {@link extractPdfText}, a minimal reader written for this project.
 *
 * The source of every document's text is recorded in its `textSource` field,
 * so a reader (and a test) can see which of the two happened. Nothing is
 * copied into the project: the PDFs are the shipped Kestrel PDFs, read from
 * `code/shared/kestrel/full/documents/`.
 *
 * ## Why a minimal PDF reader, and not a library
 *
 * The Kestrel PDFs are **born-digital text PDFs**: uncompressed streams whose
 * text operators (`Tj`) hold the document's lines. A reader that finds those
 * operators and unescapes their literals is enough, and it is about forty
 * lines of code. A third-party PDF library would be a bigger dependency than
 * the whole rest of the project, and the book does not add one.
 *
 * What this reader does **not** do is everything a real PDF library does. It
 * does not decompress Flate streams, does not read embedded fonts, does not
 * reconstruct the page layout and does not do OCR. A scanned page has no text
 * operators, so this reader returns nothing for it — which is the honest
 * answer for a text-only reader.
 *
 * ## The permission metadata is not the reader's job
 *
 * The tenant and the access groups come from the shared corpus's own record of
 * each document, so the reader and the permission filter cannot disagree about
 * who may read what. The shared layer's {@link applyAccessFilter} is what
 * applies them.
 *
 * ## The steps
 *
 *   1. `stripFrontMatter()`: take a Markdown file's body, without its YAML
 *      front matter
 *   2. `extractPdfText()`: read a PDF's text-showing operators
 *   3. `loadDocuments()`: read the 40 documents, each from its own file
 *   4. `loadUsers()`, `loadQuestions()`, `loadAclCases()`: read the fixtures
 *
 * Check with `pnpm project C`.
 */

import { readFileSync } from "node:fs";
import { loadCorpus } from "../../../shared/retrieval/index.ts";

/** The folder the Kestrel fixtures live in, relative to this file. */
const _KESTREL = new URL("../../../../shared/kestrel/full/", import.meta.url);

/** One Kestrel document, as this project reads it. */
export type KestrelDocument = {
  /** The document id, such as `KES-DOC-001`. */
  id: string;
  /** The document's title. */
  title: string;
  /** The tenant that owns the document. */
  tenantId: string;
  /** The access groups that may read the document. */
  accessGroups: string[];
  /** The media type: `text/markdown` or `application/pdf`. */
  mediaType: string;
  /** The path of the file the text came from, relative to the fixtures folder. */
  sourcePath: string;
  /** The document's text, exactly as the source file holds it. */
  text: string;
  /** Where the text came from: `markdown` or `pdf`. */
  textSource: "markdown" | "pdf";
};

/** One Kestrel user, as the fixture holds them. */
export type KestrelUser = {
  /** The user id, such as `kestrel-platform-reader`. */
  id: string;
  /** The tenant the user belongs to. */
  tenantId: string;
  /** The access groups the user holds. */
  accessGroups: string[];
  /** The user's display name. */
  displayName: string;
};

/** One labelled Kestrel question. */
export type KestrelQuestion = {
  /** The question id, such as `KES-QUESTION-001`. */
  id: string;
  /** The question text. */
  text: string;
  /**
   * The gold answer.
   *
   * **It never reaches a model input.** It is read here so the acceptance
   * test can prove it is absent from every request body, and nowhere else.
   */
  referenceAnswer: string;
  /** The documents that answer the question. */
  relevantDocIds: string[];
  /** The split the question belongs to. */
  split: "train" | "validation" | "test";
  /** The tenant the question was asked in. */
  tenantId: string;
  /** The user the question was asked by. */
  userId: string;
};

/** One access-control case from the Kestrel fixture. */
export type AclCase = {
  /** The case id, such as `KES-ACL-0001`. */
  id: string;
  /** The document the case is about. */
  docId: string;
  /** The user the case is about. */
  userId: string;
  /** The tenant the case is about. */
  tenantId: string;
  /** The groups the case is about. */
  accessGroups: string[];
  /** Whether the user may read the document. */
  expectedAllow: boolean;
  /** Why: `matching_group`, `missing_group` or `different_tenant`. */
  reason: string;
};

/**
 * The ids of the PDF documents in the corpus.
 *
 * Six of the Kestrel documents are PDFs and thirty-four are Markdown. The
 * list is here so the acceptance test can check that every one of them was
 * really read as a PDF.
 */
export const PDF_DOCUMENT_IDS = [
  "KES-DOC-011",
  "KES-DOC-018",
  "KES-DOC-027",
  "KES-DOC-029",
  "KES-DOC-035",
  "KES-DOC-037",
] as const;

/**
 * The body of a Markdown document: the file without its YAML front matter.
 *
 * The Kestrel Markdown files open with a metadata block:
 *
 * ```text
 * ---
 * id: KES-DOC-001
 * tenant_id: kestrel-platform
 * access_groups: ["engineering","support"]
 * synthetic: true
 * notice: SYNTHETIC FICTION: ...
 * ---
 * ```
 *
 * That block is the document's *metadata*, not its text. The PDFs carry no
 * such block — the PDF writer puts no metadata header in the file at all, and
 * the permissions live in the fixture's own record instead. So the ingestion
 * strips the front matter, and both formats then hold the same canonical body.
 *
 * A file with no front matter is returned unchanged.
 */
export function stripFrontMatter(_text: string): string {
  // TODO step 1: return the text after a leading `---` front-matter block,
  // and the text unchanged when there is no such block.
  throw new Error(
    "TODO step 1: strip the YAML front matter from a Markdown document",
  );
}

/**
 * The text of a PDF, or `""` when the PDF holds no readable text.
 *
 * The reader looks for the content streams and reads their text-showing
 * operators. Three operators matter for the Kestrel PDFs:
 *
 * - `Tj`: show the string in the literal parentheses that follow it;
 * - `TJ`: show an array of strings and numbers, where a number moves the
 *   cursor and a string is shown;
 * - `'` and `"`: show a string and move to the next line.
 *
 * A string literal may escape its parentheses and backslashes, so those are
 * unescaped on the way out.
 */
export function extractPdfText(_bytes: Uint8Array | string): string {
  // TODO step 2: find the `stream` ... `endstream` blocks, read the literal
  // strings that a text operator (`Tj`, `TJ`, `'`, `"`) shows, unescape them
  // and join them with newlines. A PDF with no text operator gives "".
  throw new Error("TODO step 2: read the text-showing operators of a PDF");
}

/* -------------------------------------------------------------------------
 * The fixture readers.
 * ---------------------------------------------------------------------- */

/** Read a JSON Lines fixture, skipping its `#` comment header. */
function _readJsonl(url: URL): Record<string, unknown>[] {
  const text = readFileSync(url, "utf8");
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    rows.push(JSON.parse(trimmed) as Record<string, unknown>);
  }
  return rows;
}

/** The shared corpus's own record of each document's permissions. */
function _corpusPermissions(): Map<
  string,
  { tenantId: string; accessGroups: string[] }
> {
  const corpus = loadCorpus();
  return new Map(
    corpus.documents.map((document) => [
      document.id,
      {
        tenantId: document.tenantId,
        accessGroups: [...document.accessGroups],
      },
    ]),
  );
}

/**
 * The 40 Kestrel documents, read from the fixture folder.
 *
 * Each document's text comes from its own file: the Markdown files are read
 * as they are, and the PDFs go through {@link extractPdfText}. The permission
 * metadata comes from the shared corpus, so the two cannot drift apart.
 */
export function loadDocuments(): KestrelDocument[] {
  // TODO step 3: read `documents.jsonl`, read each document's own file, put
  // the PDF documents through extractPdfText and the Markdown documents
  // through stripFrontMatter, take the tenant and the access groups from the
  // shared corpus, and record the textSource of each.
  throw new Error("TODO step 3: read the 40 Kestrel documents from disk");
}

/** The 10 Kestrel users. */
export function loadUsers(): KestrelUser[] {
  // TODO step 4: read `users.jsonl`.
  throw new Error("TODO step 4: read the 10 Kestrel users");
}

/** The 100 labelled Kestrel questions. */
export function loadQuestions(): KestrelQuestion[] {
  // TODO step 4: read `questions.jsonl`. The reference answer is read here
  // and nowhere else: it never reaches a model input.
  throw new Error("TODO step 4: read the 100 labelled Kestrel questions");
}

/** The 400 access-control cases. */
export function loadAclCases(): AclCase[] {
  // TODO step 4: read `acl_cases.jsonl`.
  throw new Error("TODO step 4: read the 400 access-control cases");
}
