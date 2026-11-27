/**
 * The RAG service: the lab's whole pipeline, end to end.
 *
 * A question comes in, the service retrieves the chunks that might answer it,
 * builds a prompt with the shared prompt builder, replays the recorded
 * generation, and returns an answer with its citations and the retrieval
 * metrics for the run.
 *
 * **Everything here is offline.** There is no network call, no API key and no
 * provider: `generate` replays a recording. The recordings live in
 * `assets/data/chapter14-generation.js`, the same file the chapter's page
 * reads, so the page and the lab can never disagree about the answers.
 *
 * **The gold answer never reaches a model input.** The reference answer — the
 * document ids a person wrote down as the ones that answer a question — is
 * used to *measure* the retrieval and to *check* the citations. It is never
 * part of the prompt the generation step sends.
 *
 * The Python twin is `code/py/labs/14/starter/service.py`. The two agree name
 * for name, argument for argument, and value for value.
 */
import { readFileSync } from "node:fs";
import type { RetrievalMetrics } from "../../../shared/metrics/index.ts";
import type {
  BuiltPrompt,
  PromptParts,
} from "../../../shared/prompts/index.ts";
import { buildCorpusIndex, type ScoredId } from "./retrieval.ts";

/** One citation: the chunk the answer came from. */
export type Citation = {
  /** The document the chunk came from. */
  docId: string;
  /** The chunk's id, such as "KES-DOC-020-0". */
  chunkId: string;
  /** The chunk's text, which is what the reader checks. */
  text: string;
  /** The score the chunk was retrieved with. */
  score: number;
};

/** The answer the service returns. */
export type RagAnswer = {
  /** The answer text. */
  answer: string;
  /** The chunks the answer was drawn from. */
  citations: Citation[];
  /** Everything that was retrieved, best first. */
  retrieved: ScoredId[];
  /** The retrieval metrics for the question. */
  metrics: RetrievalMetrics;
};

/** How to answer a question. */
export type RagOptions = {
  /** How many chunks to retrieve. The default is 3. */
  k?: number;
  /** The caller's tenant. Required: without it the search cannot check the tenant. */
  tenantId: string;
  /** The caller's groups. An empty list denies everything. */
  groups: readonly string[];
  /** The price of one million input tokens, in US dollars. */
  pricePerMillionTokens?: number;
};

/** One recorded reply: the answer and the chunks it cites. */
export type RecordedReply = {
  /** The question's id. */
  questionId: string;
  /** The question's text. */
  question: string;
  /** The recorded answer. */
  answer: string;
  /** The chunks the answer was drawn from. */
  citations: { chunkId: string; docId: string; text: string }[];
  /** The ranking the shared layer gave the question. */
  retrieved: { id: string; score: number }[];
};

type GenerationFile = {
  provenance: string;
  chunkSize: number;
  overlap: number;
  replies: RecordedReply[];
};

const FILE = new URL(
  "../../../../../assets/data/chapter14-generation.js",
  import.meta.url,
);
const PREFIX = "window.CH14_GENERATION = ";

/** Read the recorded replies. The file is a classic script; strip the assignment to get JSON. */
export function loadReplies(): GenerationFile {
  const source = readFileSync(FILE, "utf8").trim();
  const start = source.indexOf(PREFIX);
  if (start === -1 || !source.endsWith(";")) {
    throw new Error("chapter14-generation.js has an unexpected shape");
  }
  return JSON.parse(source.slice(start + PREFIX.length, -1)) as GenerationFile;
}

const RECORDINGS = loadReplies();

/** Every recorded reply, in question-id order. */
export const REPLIES: RecordedReply[] = RECORDINGS.replies;

/** Where the recordings came from, so the lab can say it out loud. */
export const PROVENANCE: string = RECORDINGS.provenance;

/** The chunk size the lab cuts documents at. */
export const CHUNK_SIZE: number = RECORDINGS.chunkSize;

/** How many characters two neighbouring chunks share. */
export const OVERLAP: number = RECORDINGS.overlap;

/** How many chunks the service retrieves by default. */
export const DEFAULT_K = 3;

/**
 * The parts of the prompt the generation step sends.
 *
 * **YOUR CHANGE:** the context section is the retrieved chunks. The **gold
 * answer is not here**: the reference answer is never part of the prompt.
 */
export function buildPromptParts(
  question: string,
  retrieved: readonly Citation[],
): PromptParts {
  const context = retrieved
    .map((citation) => `[${citation.chunkId}]\n${citation.text}`)
    .join("\n\n");
  return {
    role: "You are the Kestrel support assistant.",
    task: `Answer the question using only the retrieved context. If the context does not answer it, say so.\n\nQuestion: ${question}`,
    context,
    constraints: [
      "Use only the retrieved context.",
      "Cite the id of every chunk you used, in square brackets.",
      "Say so plainly when the context does not answer the question.",
    ],
    outputFormat: "A short paragraph, with the chunk ids in square brackets.",
  };
}

/**
 * The request body the generation step would send.
 *
 * This is the one place a request body is built, so it is the one place the
 * "the gold answer never reaches a model input" rule can be checked. The body
 * carries the prompt and the model name; it carries no reference answer.
 */
export function buildRequestBody(
  prompt: BuiltPrompt,
  model = "kestrel-rag-recording",
): { model: string; messages: { role: string; content: string }[] } {
  return {
    model,
    messages: [{ role: "user", content: prompt.text }],
  };
}

/**
 * The RAG service: retrieve, build the prompt, generate, cite.
 *
 * **YOUR CHANGE:** the retrieval is the empty chunker's job now. Fill
 * `retrieve` in with the shared layer's `embed` and `retrieve`, and the
 * citations with the shared layer's `chunk`.
 */
export class RagService {
  /** The index the service searches, seeded for the exercise. */
  readonly index;

  constructor() {
    this.index = buildCorpusIndex();
  }

  /**
   * The chunks a question retrieves, best first.
   *
   * **YOUR CHANGE:** embed the question with the shared embedder — a lookup
   * over the corpus's precomputed vectors, not a model running — and search
   * the index with the shared search. The caller's tenant and groups go into
   * that search, before the ranking; with no identity, deny the request.
   */
  retrieve(_question: string, _options: RagOptions): ScoredId[] {
    throw new Error(
      "not implemented yet: use the shared retrieval layer (shared/retrieval)",
    );
  }

  /**
   * Answer a question.
   *
   * **YOUR CHANGE:** retrieve, cut the retrieved documents into chunks with
   * the shared chunker, build the prompt with the shared builder, and return
   * the answer with its citations.
   */
  answer(_question: string, _options: RagOptions): RagAnswer {
    throw new Error(
      "not implemented yet: use the shared retrieval layer (shared/retrieval)",
    );
  }
}

/**
 * Measure the retrieval on the held-out test split.
 *
 * **YOUR CHANGE:** ask every test question against the shared corpus and
 * measure with the shared metrics.
 */
export function measureRetrieval(_k: number = DEFAULT_K): {
  metrics: RetrievalMetrics;
  perQuestion: {
    id: string;
    text: string;
    relevantDocIds: string[];
    ranked: string[];
    hits: number;
    reciprocalRank: number;
  }[];
} {
  throw new Error(
    "not implemented yet: use the shared retrieval layer (shared/retrieval)",
  );
}
