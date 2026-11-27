/**
 * Project C's document corpus: the 40 Kestrel documents, read from disk.
 *
 * ## Where each document's text comes from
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
 * answer for a text-only reader, and the reason the project's ingestion
 * reports a document with no extracted text rather than indexing an empty
 * successful document.
 *
 * ## The permission metadata is not the reader's job
 *
 * The tenant and the access groups come from the shared corpus's own record
 * of each document, so the reader and the permission filter cannot disagree
 * about who may read what. The shared layer's
 * {@link applyAccessFilter} is what applies them.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadCorpus } from "../../../shared/retrieval/index.ts";

/** The folder the Kestrel fixtures live in, relative to this file. */
const KESTREL = new URL("../../../../shared/kestrel/full/", import.meta.url);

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
  /**
   * The document's text, exactly as the source file holds it.
   *
   * For a PDF this is the extracted text: the same words as the Markdown
   * representation, wrapped differently by the PDF writer.
   */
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

/* -------------------------------------------------------------------------
 * The minimal PDF text reader.
 * ---------------------------------------------------------------------- */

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
 * strips the front matter, and both formats then hold the same canonical
 * body: the Markdown file's body and the PDF's extracted text differ only in
 * how the lines are wrapped.
 *
 * A file with no front matter is returned unchanged.
 */
export function stripFrontMatter(text: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (match === null) return text;
  return text.slice(match[0].length);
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
 *
 * **What it does not do.** It does not decompress a Flate stream, does not
 * read an embedded font's encoding and does not reconstruct the page. A PDF
 * that stores its text in a compressed stream therefore yields nothing here,
 * and so does a scanned page. Both are reported as "no text extracted" rather
 * than silently indexed as an empty successful document.
 */
export function extractPdfText(bytes: Uint8Array | string): string {
  // #region pdf-reader
  const raw =
    typeof bytes === "string" ? bytes : new TextDecoder("latin1").decode(bytes);
  const lines: string[] = [];
  // A content stream is introduced by `stream` and closed by `endstream`.
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match = streamPattern.exec(raw);
  while (match !== null) {
    const stream = match[1] ?? "";
    lines.push(...pdfStreamText(stream));
    match = streamPattern.exec(raw);
  }
  return lines.join("\n");
  // #endregion pdf-reader
}

/** The text a PDF content stream shows, line by line. */
function pdfStreamText(stream: string): string[] {
  const lines: string[] = [];
  // A literal string: `( ... )`, with the usual backslash escapes.
  const literal = /\(((?:\\.|[^\\()])*)\)/g;
  let match = literal.exec(stream);
  while (match !== null) {
    const before = stream.slice(0, match.index);
    // The operator after the string tells us what to do with it.
    const after = stream.slice(match.index + match[0].length);
    const operator = /^\s*(Tj|TJ|'|")/.exec(after);
    const isArray = /^\s*TJ/.test(after);
    // A string inside a `TJ` array is shown too, but a string that is a
    // dictionary key or a metadata value is not. The Kestrel PDFs only use
    // `Tj`, so an unrecognised operator is skipped.
    if (operator !== null || isArray) {
      void before;
      lines.push(unescapePdfString(match[1] ?? ""));
    }
    match = literal.exec(stream);
  }
  return lines;
}

/** Undo the backslash escapes inside a PDF literal string. */
function unescapePdfString(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char !== "\\") {
      out += char;
      continue;
    }
    const next = text[i + 1];
    i += 1;
    switch (next) {
      case "n":
        out += "\n";
        break;
      case "r":
        out += "\r";
        break;
      case "t":
        out += "\t";
        break;
      case "b":
        out += "\b";
        break;
      case "f":
        out += "\f";
        break;
      case "\n":
        // A line continuation: the escape and the newline both vanish.
        break;
      default:
        out += next ?? "";
        break;
    }
  }
  return out;
}

/* -------------------------------------------------------------------------
 * The fixture readers.
 * ---------------------------------------------------------------------- */

/** Read a JSON Lines fixture, skipping its `#` comment header. */
function readJsonl(url: URL): Record<string, unknown>[] {
  const text = readFileSync(url, "utf8");
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    rows.push(JSON.parse(trimmed) as Record<string, unknown>);
  }
  return rows;
}

let cachedDocuments: KestrelDocument[] | undefined;
let cachedUsers: KestrelUser[] | undefined;
let cachedQuestions: KestrelQuestion[] | undefined;
let cachedAclCases: AclCase[] | undefined;

/** The shared corpus's own record of each document's permissions. */
function corpusPermissions(): Map<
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
  if (cachedDocuments !== undefined) return cachedDocuments;
  const permissions = corpusPermissions();
  const rows = readJsonl(new URL("documents.jsonl", KESTREL));
  const documents: KestrelDocument[] = [];
  for (const row of rows) {
    const id = String(row.id ?? "");
    const mediaType = String(row.media_type ?? "");
    const sourcePath = String(row.source_path ?? "");
    const isPdf = mediaType === "application/pdf";
    const file = new URL(sourcePath, KESTREL);
    const bytes = readFileSync(file);
    const text = isPdf
      ? extractPdfText(bytes)
      : stripFrontMatter(bytes.toString("utf8"));
    const permission = permissions.get(id);
    documents.push({
      id,
      title: String(row.title ?? id),
      tenantId: permission?.tenantId ?? String(row.tenant_id ?? ""),
      accessGroups: permission?.accessGroups ?? [],
      mediaType,
      sourcePath,
      text,
      textSource: isPdf ? "pdf" : "markdown",
    });
  }
  cachedDocuments = documents;
  return documents;
}

/** The 10 Kestrel users. */
export function loadUsers(): KestrelUser[] {
  if (cachedUsers !== undefined) return cachedUsers;
  cachedUsers = readJsonl(new URL("users.jsonl", KESTREL)).map((row) => ({
    id: String(row.id ?? ""),
    tenantId: String(row.tenant_id ?? ""),
    accessGroups: (row.access_groups as string[] | undefined) ?? [],
    displayName: String(row.display_name ?? ""),
  }));
  return cachedUsers;
}

/** The 100 labelled Kestrel questions. */
export function loadQuestions(): KestrelQuestion[] {
  if (cachedQuestions !== undefined) return cachedQuestions;
  cachedQuestions = readJsonl(new URL("questions.jsonl", KESTREL)).map(
    (row) => ({
      id: String(row.id ?? ""),
      text: String(row.question ?? ""),
      referenceAnswer: String(row.reference_answer ?? ""),
      relevantDocIds: (row.relevant_doc_ids as string[] | undefined) ?? [],
      split: (row.split as KestrelQuestion["split"]) ?? "train",
      tenantId: String(row.tenant_id ?? ""),
      userId: String(row.user_id ?? ""),
    }),
  );
  return cachedQuestions;
}

/** The 400 access-control cases. */
export function loadAclCases(): AclCase[] {
  if (cachedAclCases !== undefined) return cachedAclCases;
  cachedAclCases = readJsonl(new URL("acl_cases.jsonl", KESTREL)).map(
    (row) => ({
      id: String(row.id ?? ""),
      docId: String(row.doc_id ?? ""),
      userId: String(row.user_id ?? ""),
      tenantId: String(row.tenant_id ?? ""),
      accessGroups: (row.access_groups as string[] | undefined) ?? [],
      expectedAllow: Boolean(row.expected_allow),
      reason: String(row.reason ?? ""),
    }),
  );
  return cachedAclCases;
}

/** The fixture folder, for a reader who wants to look at the files. */
export function kestrelFolder(): string {
  return fileURLToPath(KESTREL);
}
