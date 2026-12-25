/**
 * Chapter 14's second example: the RAG as a graph.
 *
 * Run it with `npx tsx examples/14/graph.ts`. The output is recorded in
 * `graph.txt`, and the Python twin prints the same lines.
 *
 * **On the libraries.** The plan for this chapter asks for a "Try it" that
 * runs Haystack in the Python track and `@mastra/rag` in the TypeScript
 * track. Neither library is a dependency of this book, and the book's rule is
 * that the default answer to "we need a library" is **no library**: the
 * vector search, the chunker, the metrics and the index are all written in
 * the book, which is the point of the book. So this example writes the
 * pipeline the way those libraries write it -- **components**, a **pipeline**
 * that connects them, and a **run** that threads the state through -- with
 * no dependency at all.
 *
 * That is not a consolation prize. It is the shape you have to understand
 * before any of those libraries makes sense: a component takes something and
 * returns something, a pipeline says what runs after what, and a run is one
 * pass through the pipeline with one state. Haystack's `Retriever` and
 * `PromptBuilder` are components; there a pipeline can also branch and loop,
 * and the `DocumentStore` is what the retriever reads. `@mastra/rag`'s chunking,
 * vector query and generate are components. LangGraph's `StateGraph` is the
 * same idea with a branch in it, and Exercise 14.3 builds that one.
 *
 * The components here are the book's own: the shared chunker, the shared
 * retrieval layer and the shared prompt builder. **Everything here is
 * offline.** The generation step replays a recording, so there is no
 * network call, no key and no provider.
 *
 * The Python twin is `code/py/examples/14/graph.py`.
 */
import { readFileSync } from "node:fs";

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
};

/** The state one component receives and the state it returns. */
type ComponentState = {
  question: string;
  chunks: { id: string; docId: string; text: string; score: number }[];
  prompt: BuiltPrompt | null;
  answer: string;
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

/**
 * The reader this example answers for: `kestrel-platform-reader` from the
 * shipped users dataset. The access filter is part of the retriever, not a
 * display step: a document the reader may not read is never retrieved.
 */
const READER = {
  tenantId: "kestrel-platform",
  groups: ["engineering", "support"],
};

/**
 * A component: it takes the state and returns the state.
 *
 * This is the whole idea behind every pipeline library in this space. The
 * component does not know what runs before it or after it; it only knows
 * what it takes and what it gives back.
 */
type Component = (state: ComponentState) => ComponentState;

/** The retriever component: the shared retrieval layer, plus the chunker. */
const retriever: Component = (state) => {
  const corpus = loadCorpus();
  const index = buildCorpusIndex();
  const granted = new Set(READER.groups);
  const results: ScoredId[] = retrieve(embed(state.question), index, {
    k: 3,
    filter: (entry) =>
      entry.tenantId === READER.tenantId &&
      (entry.accessGroups ?? []).some((group) => granted.has(group)),
  });
  const chunks = results.map((result) => {
    const document = corpus.documents.find((entry) => entry.id === result.id);
    const pieces = document
      ? chunk(document.text, {
          chunkSize: 400,
          overlap: 80,
          documentId: document.id,
        })
      : [];
    const first = pieces[0];
    return {
      id: first ? first.id : `${result.id}-0`,
      docId: result.id,
      text: first ? first.text : (document?.text ?? ""),
      score: result.score,
    };
  });
  return { ...state, chunks };
};

/** The prompt builder component: the shared prompt builder. */
const promptBuilder: Component = (state) => {
  const parts: PromptParts = {
    role: "You are the Kestrel support assistant.",
    task:
      "Answer the question using only the retrieved context. If the " +
      "context does not answer it, say so.\n\n" +
      `Question: ${state.question}`,
    context: state.chunks
      .map((chunk) => `[${chunk.id}]\n${chunk.text}`)
      .join("\n\n"),
    constraints: [
      "Use only the retrieved context.",
      "Cite the id of every chunk you used, in square brackets.",
      "Say so plainly when the context does not answer the question.",
    ],
    outputFormat: "A short paragraph, with the chunk ids in square brackets.",
  };
  return { ...state, prompt: buildPrompt(parts) };
};

/** The generator component: the recorded generation, replayed. */
const generator: Component = (state) => {
  const reply = REPLIES.find((entry) => entry.question === state.question);
  if (!reply) {
    throw new Error(
      `no recording for that question: ${state.question}. ` +
        "The example replays recordings; it does not call a model.",
    );
  }
  return { ...state, answer: reply.answer };
};

/** The pipeline: the components, in the order they run. */
const PIPELINE: { name: string; component: Component }[] = [
  { name: "retriever", component: retriever },
  { name: "promptBuilder", component: promptBuilder },
  { name: "generator", component: generator },
];

function run(question: string): ComponentState {
  let state: ComponentState = {
    question,
    chunks: [],
    prompt: null,
    answer: "",
  };
  for (const step of PIPELINE) {
    state = step.component(state);
  }
  return state;
}

const question = REPLIES[0]?.question ?? "";
const result = run(question);

console.log("Pipeline");
console.log("--------");
for (const [index, step] of PIPELINE.entries()) {
  console.log(`${index + 1}. ${step.name}`);
}
console.log();
console.log("Question");
console.log("--------");
console.log(question);
console.log();
console.log("Retrieved chunks");
console.log("----------------");
for (const chunk of result.chunks) {
  console.log(
    `${chunk.id}\t${chunk.score.toFixed(6)}\t${chunk.text.slice(0, 44)}`,
  );
}
console.log();
console.log("Prompt");
console.log("------");
console.log(`${result.prompt?.tokens ?? 0} tokens`);
console.log();
console.log("Answer");
console.log("------");
console.log(result.answer);
