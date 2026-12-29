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
 * part of the prompt the generation step sends. `buildRequestBody` is the one
 * place a request body is built, and a checkpoint test reads it to prove the
 * gold answer is not in it.
 *
 * The Python twin is `code/py/labs/14/solution/service.py`. The two agree name
 * for name, argument for argument, and value for value.
 */
import { readFileSync } from "node:fs";
import { liveProvider } from "../../../shared/live/index.ts";
import {
  type RetrievalMetrics,
  retrievalMetrics,
} from "../../../shared/metrics/index.ts";
import {
  type BuiltPrompt,
  buildPrompt,
  type PromptParts,
} from "../../../shared/prompts/index.ts";
import {
  buildCorpusIndex,
  chunk,
  embed,
  loadCorpus,
  retrieve,
  type ScoredId,
} from "./retrieval.ts";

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
  /** The prompt the generation step was given. */
  prompt: BuiltPrompt;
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
 * The context section is the retrieved chunks, joined under their ids. The
 * **gold answer is not here**: the reference answer is never part of the
 * prompt.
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
 * The service is constructed once and then answers many questions, because
 * the index is the expensive part and it is the same for every question.
 */
export class RagService {
  /** The index the service searches. */
  private readonly index;

  constructor() {
    this.index = buildCorpusIndex();
  }

  /**
   * The chunks a question retrieves, best first.
   *
   * The question is embedded with the shared embedder — a lookup over the
   * corpus's precomputed vectors, not a model running — and the shared search
   * returns the top `k`. The caller's tenant and groups are part of the
   * search, not a later display filter: a document the caller may not read is
   * never scored or ranked. With no identity the service denies the request
   * rather than failing open.
   */
  retrieve(question: string, options: RagOptions): ScoredId[] {
    const tenant = options.tenantId;
    const groups = options.groups ?? [];
    if (
      typeof tenant !== "string" ||
      tenant.length === 0 ||
      groups.length === 0
    ) {
      throw new RangeError("retrieve needs the caller's tenant and groups");
    }
    const granted = new Set(groups);
    const k = options.k ?? DEFAULT_K;
    const query = embed(question);
    return retrieve(query, this.index, {
      k,
      filter: (entry) =>
        entry.tenantId === tenant &&
        (entry.accessGroups ?? []).some((group) => granted.has(group)),
    });
  }

  /**
   * Answer a question.
   *
   * The answer comes from the recording, so the lab needs no network and no
   * key. The citations come from the retrieval, so they are the chunks this
   * question actually found.
   */
  answer(question: string, options: RagOptions): RagAnswer {
    const retrieved = this.retrieve(question, options);
    const citations: Citation[] = retrieved.map((result) => {
      const document = loadCorpus().documents.find(
        (entry) => entry.id === result.id,
      );
      const pieces = chunk(document?.text ?? "", {
        chunkSize: CHUNK_SIZE,
        overlap: OVERLAP,
        documentId: result.id,
      });
      const piece = pieces[0];
      return {
        docId: result.id,
        chunkId: piece?.id ?? `${result.id}-0`,
        text: piece?.text ?? document?.text ?? "",
        score: result.score,
      };
    });

    const prompt = buildPrompt(buildPromptParts(question, citations), {
      ...(options.pricePerMillionTokens === undefined
        ? {}
        : { pricePerMillionTokens: options.pricePerMillionTokens }),
    });

    const reply = REPLIES.find((entry) => entry.question === question);
    const live = liveProvider();
    let answerText: string;
    if (live) {
      // LIVE=1: the same request body goes to a local model instead.
      const body = buildRequestBody(prompt);
      answerText = live.chatSync(
        body.messages.map((m) => ({
          role: "user" as const,
          content: m.content,
        })),
      ).text;
    } else if (reply === undefined) {
      throw new Error(
        `no recording for that question: ${question}. The lab replays recordings; run with LIVE=1 against a local model (see Run the code) to ask a model instead.`,
      );
    } else {
      answerText = reply.answer;
    }
    // The relevant documents: the recording's, or the corpus question's.
    const relevant = reply
      ? reply.citations.map((citation) => citation.docId)
      : [
          ...(loadCorpus().questions.find((entry) => entry.text === question)
            ?.relevantDocIds ?? []),
        ];

    return {
      answer: answerText,
      citations,
      retrieved,
      prompt,
      metrics: retrievalMetrics(
        [
          {
            ranked: retrieved.map((result) => result.id),
            relevant,
          },
        ],
        options.k ?? DEFAULT_K,
      ),
    };
  }
}

/**
 * Measure the retrieval on the held-out test split.
 *
 * The test split is the split that was never used to fit anything, so it is
 * the split a reader measures on. Every question in it is asked against the
 * shared corpus, and the metrics come from the shared measurement layer.
 */
export function measureRetrieval(k: number = DEFAULT_K): {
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
  const corpus = loadCorpus();
  const index = buildCorpusIndex();
  const questions = corpus.questions.filter(
    (question) => question.split === "test",
  );
  const perQuestion = questions.map((question) => {
    const ranked = retrieve(embed(question.text), index, { k });
    const relevant = new Set(question.relevantDocIds);
    const hits = ranked.filter((result) => relevant.has(result.id)).length;
    const firstHit = ranked.findIndex((result) => relevant.has(result.id));
    return {
      id: question.id,
      text: question.text,
      relevantDocIds: question.relevantDocIds,
      ranked: ranked.map((result) => result.id),
      hits,
      reciprocalRank: firstHit === -1 ? 0 : 1 / (firstHit + 1),
    };
  });
  const queries = perQuestion.map((row) => ({
    ranked: row.ranked,
    relevant: row.relevantDocIds,
  }));
  return { metrics: retrievalMetrics(queries, k), perQuestion };
}
