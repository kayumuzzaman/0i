/**
 * Chapter 14's example: the RAG pipeline, end to end, in one file.
 *
 * Run it with `npx tsx examples/14/pipeline.ts`. The output is recorded in
 * `pipeline.txt`, and the Python twin prints the same lines.
 *
 * The pipeline is the lab's, without the lab's ceremony: a question comes in,
 * the shared retrieval layer finds the documents that might answer it, the
 * shared chunker cuts them, the shared prompt builder assembles the prompt,
 * and the recorded generation replays the answer.
 *
 * **Everything here is offline.** The generation step replays a recording
 * from `assets/data/chapter14-generation.js`; there is no network call, no
 * key and no provider. The retrieval is the shared layer's, and the vectors
 * it searches are the precomputed ones the shipped corpus holds: the
 * embedding is a **lookup** over them, not a model running in-process.
 *
 * The measurement at the end is the shared measurement layer's, over the
 * **held-out test split** of the 100 Kestrel questions: the split that was
 * never used to fit or select anything.
 *
 * The Python twin is `code/py/examples/14/pipeline.py`.
 */
import { readFileSync } from "node:fs";
import {
  type RetrievalMetrics,
  retrievalMetrics,
} from "../../shared/metrics/index.ts";
import {
  type BuiltPrompt,
  buildPrompt,
  type PromptParts,
} from "../../shared/prompts/index.ts";
import {
  buildCorpusIndex,
  chunk,
  embed,
  loadCorpus,
  retrieve,
  type ScoredId,
} from "../../shared/retrieval/index.ts";

const GENERATION_FILE = new URL(
  "../../../../assets/data/chapter14-generation.js",
  import.meta.url,
);

const PREFIX = "window.CH14_GENERATION = ";

type RecordedReply = {
  questionId: string;
  question: string;
  answer: string;
  citations: { docId: string; chunkId: string; text: string }[];
};

function loadReplies(): RecordedReply[] {
  const source = readFileSync(GENERATION_FILE, "utf8").trim();
  const start = source.indexOf(PREFIX);
  if (start === -1 || !source.endsWith(";")) {
    throw new Error("chapter14-generation.js has an unexpected shape");
  }
  const payload = JSON.parse(source.slice(start + PREFIX.length, -1)) as {
    replies: RecordedReply[];
  };
  return payload.replies;
}

const REPLIES = loadReplies();

/** The chunk size the pipeline cuts documents at. */
const CHUNK_SIZE = 400;

/** How many characters two neighbouring chunks share. */
const OVERLAP = 80;

/** How many documents the retrieval keeps. */
const K = 3;

/**
 * The reader this example answers for: `kestrel-platform-reader` from the
 * shipped users dataset (tenant `kestrel-platform`, groups `engineering` and
 * `support`). A RAG service must know who is asking. Running the same question
 * for a reader with no identity denies it instead of showing every tenant's
 * documents.
 */
const READER = {
  tenantId: "kestrel-platform",
  groups: ["engineering", "support"],
};

type Citation = {
  docId: string;
  chunkId: string;
  text: string;
  score: number;
};

/** Retrieve, chunk and cite, for one question. */
function retrieveCitations(question: string): {
  retrieved: ScoredId[];
  citations: Citation[];
} {
  const corpus = loadCorpus();
  const index = buildCorpusIndex();
  if (READER.groups.length === 0) {
    throw new Error("no reader identity: deny rather than search every tenant");
  }
  const granted = new Set(READER.groups);
  // The filter is inside the search: a denied document is never scored, never
  // ranked and never enters the prompt. Filtering a finished top-k would
  // still have read (and logged) the rows it throws away.
  const retrieved = retrieve(embed(question), index, {
    k: K,
    filter: (entry) =>
      entry.tenantId === READER.tenantId &&
      (entry.accessGroups ?? []).some((group) => granted.has(group)),
  });
  const citations: Citation[] = [];
  for (const result of retrieved) {
    const document = corpus.documents.find((entry) => entry.id === result.id);
    if (!document) continue;
    const pieces = chunk(document.text, {
      chunkSize: CHUNK_SIZE,
      overlap: OVERLAP,
      documentId: document.id,
    });
    const first = pieces[0];
    citations.push({
      docId: result.id,
      chunkId: first ? first.id : `${result.id}-0`,
      text: first ? first.text : document.text,
      score: result.score,
    });
  }
  return { retrieved, citations };
}

/** Build the prompt the generation step would send. */
function buildParts(question: string, citations: Citation[]): PromptParts {
  return {
    role: "You are the Kestrel support assistant.",
    task:
      "Answer the question using only the retrieved context. If the " +
      "context does not answer it, say so.\n\n" +
      `Question: ${question}`,
    context: citations
      .map((citation) => `[${citation.chunkId}]\n${citation.text}`)
      .join("\n\n"),
    constraints: [
      "Use only the retrieved context.",
      "Cite the id of every chunk you used, in square brackets.",
      "Say so plainly when the context does not answer the question.",
    ],
    outputFormat: "A short paragraph, with the chunk ids in square brackets.",
  };
}

/** The whole pipeline for one question. */
function answer(question: string): {
  answer: string;
  citations: Citation[];
  retrieved: ScoredId[];
  prompt: BuiltPrompt;
} {
  const { retrieved, citations } = retrieveCitations(question);
  const prompt = buildPrompt(buildParts(question, citations));
  const reply = REPLIES.find((entry) => entry.question === question);
  if (!reply) {
    throw new Error(
      `no recording for that question: ${question}. ` +
        "The example replays recordings; it does not call a model.",
    );
  }
  return { answer: reply.answer, citations, retrieved, prompt };
}

/**
 * Measure the raw retrieval on the held-out test split.
 *
 * This is a property of the index and the queries, not a served answer: no
 * reader is being answered here, so no access filter is applied. The served
 * path above is always tenant- and group-scoped.
 */
function measure(k: number = K): {
  metrics: RetrievalMetrics;
  perQuestion: { id: string; hits: number; reciprocalRank: number }[];
} {
  const corpus = loadCorpus();
  const index = buildCorpusIndex();
  const questions = corpus.questions.filter((q) => q.split === "test");
  const perQuestion: { id: string; hits: number; reciprocalRank: number }[] =
    [];
  for (const question of questions) {
    const ranked = retrieve(embed(question.text), index, { k });
    const relevant = new Set(question.relevantDocIds);
    const hits = ranked.filter((result) => relevant.has(result.id)).length;
    const first = ranked.findIndex((result) => relevant.has(result.id));
    perQuestion.push({
      id: question.id,
      hits,
      reciprocalRank: first === -1 ? 0 : 1 / (first + 1),
    });
  }
  const metrics = retrievalMetrics(
    questions.map((question) => {
      const ranked = retrieve(embed(question.text), index, { k });
      return {
        ranked: ranked.map((result) => result.id),
        relevant: question.relevantDocIds,
      };
    }),
    k,
  );
  return { metrics, perQuestion };
}

const question = REPLIES[0]?.question ?? "";
const result = answer(question);

console.log("Question");
console.log("--------");
console.log(question);
console.log();
console.log(`Reader: ${READER.tenantId} / ${READER.groups.join(", ")}`);
console.log();
console.log("Retrieved");
console.log("---------");
for (const entry of result.retrieved) {
  console.log(`${entry.id}\t${entry.score.toFixed(6)}`);
}
console.log();
console.log("Context sent to the model");
console.log("------------------------");
console.log(`${result.prompt.tokens} tokens`);
console.log();
console.log("Answer");
console.log("------");
console.log(result.answer);
console.log();
console.log("Chunks given to the model");
console.log("-------------------------");
for (const citation of result.citations) {
  console.log(`${citation.chunkId}\t${citation.text.slice(0, 60)}`);
}
console.log();
console.log("Measured on the held-out test split");
console.log("-----------------------------------");
const measured = measure(K);
console.log(`Questions: ${measured.perQuestion.length}`);
console.log(`Recall@${K}: ${measured.metrics.recallAtK.toFixed(4)}`);
console.log(`MRR: ${measured.metrics.meanReciprocalRank.toFixed(4)}`);
console.log(`nDCG: ${measured.metrics.ndcg.toFixed(4)}`);
