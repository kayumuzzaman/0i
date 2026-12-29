/**
 * Exercise 14.3 · the RAG as a graph.
 *
 * Lab 14 writes the RAG pipeline as a straight line: retrieve, then
 * generate. That is the right shape for a pipeline with no decisions in it,
 * and it is the wrong shape for the moment a decision appears. A retrieval
 * that finds nothing has to be told to stop. A citation that does not answer
 * the question has to be sent back for another look. Once the pipeline has a
 * branch, "a list of steps" stops being enough and the pipeline wants to be
 * a **graph**: a set of **nodes** that each take the **state** and return
 * an update to it, and a set of **edges** that say which node runs next.
 *
 * This exercise builds that graph from scratch. It is the same shape
 * LangGraph draws -- `StateGraph`, a state schema, nodes, edges and a
 * conditional edge -- and it is written out rather than imported, because
 * the shape is the point and a library call would hide it. Chapter 19 takes
 * the same graph to the real LangGraph library, and the node bodies there
 * are the ones here.
 *
 * **The graph.**
 *
 * ```
 *   START -> retrieve -> grade -> (hit)  -> generate -> END
 *                              -> (miss) -> retrieve   (back to the top)
 * ```
 *
 * - `retrieve` is the shared retrieval layer: embed the question, search the
 *   corpus index, keep the top `k`.
 * - `grade` looks at the retrieved documents and decides whether they are
 *   good enough to answer the question. It is the node a straight-line
 *   pipeline does not have.
 * - `generate` builds the prompt with the shared prompt builder and replays
 *   the recorded reply.
 * - The edge between `grade` and `generate` is **conditional**: it looks at
 *   the state's `attempts` and `enough` and decides where to go next.
 *
 * **The state** is one object that every node reads and every node returns
 * an update for. It carries the question, the retrieved documents, the
 * citations, the answer, the attempt count and the graph's own trace.
 *
 * **The loop is bounded.** The graph retries at most `maxAttempts` times and
 * then gives up and says so, because a graph that can loop forever is a
 * graph that will, given a question it cannot answer. A bounded retry with
 * an honest failure is the difference between a graph and a hang.
 *
 * **Everything here is offline.** The generation step replays the recorded
 * replies in `assets/data/chapter14-generation.js`, so there is no network
 * call, no key and no provider. The retrieval is the shared layer's, and the
 * prompt is the shared prompt builder's.
 *
 * The Python twin is `code/py/exercises/14.3/solution/index.py` and the two
 * agree name for name and value for value.
 */

import { readFileSync } from "node:fs";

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
} from "../../../shared/retrieval/index.ts";

/** The recorded replies, replayed instead of calling a model. */
export type RecordedReply = {
  questionId: string;
  question: string;
  answer: string;
  citations: { docId: string; chunkId: string; text: string }[];
  retrieved: { id: string; score: number }[];
};

/** One step the graph took. */
export type TraceStep = {
  /** The node's name. */
  node: string;
  /** What the node decided, in one line. */
  detail: string;
};

/** The state the graph threads between its nodes. */
export type GraphState = {
  /** The question the user asked. */
  question: string;
  /** The documents the retrieval returned, best first. */
  retrieved: ScoredId[];
  /** The chunks the model would be handed. */
  citations: { docId: string; chunkId: string; text: string; score: number }[];
  /** Whether the retrieved documents are good enough to answer the question. */
  enough: boolean;
  /** How many times the graph has retrieved. */
  attempts: number;
  /** The answer, once the generate node has run. */
  answer: string;
  /** The graph's own trace: every node it ran, in order. */
  trace: TraceStep[];
};

/** What a node returns: the part of the state it changed. */
export type StateUpdate = Partial<GraphState>;

/** A node: it reads the state and returns an update. */
export type Node = (state: GraphState) => StateUpdate;

/** How many times the graph retries before it gives up. */
export const DEFAULT_MAX_ATTEMPTS = 2;

/** The score a document has to reach for the graph to call it good enough. */
export const DEFAULT_MIN_SCORE = 0.3;

/** How many documents the retrieval keeps. */
export const DEFAULT_K = 3;

/** The answer when no attempt found documents that are good enough. */
export const NO_ANSWER =
  "I could not find documents that answer this question.";

const GENERATION_FILE = new URL(
  "../../../../../assets/data/chapter14-generation.js",
  import.meta.url,
);

const PREFIX = "window.CH14_GENERATION = ";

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

/** Every recorded reply, in question-id order. */
export const REPLIES: RecordedReply[] = loadReplies();

/** Where the recordings came from, so the reader can say it out loud. */
export const PROVENANCE: string =
  "Chapter 14's recorded generation replies. EXAMPLE data, written by hand " +
  "for this book and generated from the shared retrieval layer " +
  "(code/ts/shared/retrieval) and the shared measurement layer " +
  "(code/ts/shared/metrics). The vectors are the precomputed vectors the " +
  "shared corpus ships: the embedding is a lookup over them, not a model " +
  "running. Nothing here was captured from a live API, and nothing here is " +
  "a measurement of a real model or of a real corpus.";

/**
 * The graph's state at the start of a run.
 *
 * Everything but the question is empty: the graph fills the rest in as it
 * goes, node by node.
 */
export function initialState(question: string): GraphState {
  return {
    question,
    retrieved: [],
    citations: [],
    enough: false,
    attempts: 0,
    answer: "",
    trace: [],
  };
}

/**
 * The `retrieve` node.
 *
 * It embeds the question with the shared embedder, searches the corpus
 * index with the shared search, cuts each retrieved document into chunks
 * with the shared chunker, and returns the documents and the chunks.
 *
 * The chunks it returns are the ones the model would be handed, so the
 * citations come out of the retrieval rather than being invented afterwards.
 */
export function retrieveNode(
  state: GraphState,
  k: number = DEFAULT_K,
): StateUpdate {
  const corpus = loadCorpus();
  const index = buildCorpusIndex();
  const results = retrieve(embed(state.question), index, { k });
  const citations: GraphState["citations"] = [];
  for (const result of results) {
    const document = corpus.documents.find((entry) => entry.id === result.id);
    if (!document) continue;
    const pieces = chunk(document.text, {
      chunkSize: 400,
      overlap: 80,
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
  return {
    retrieved: results,
    citations,
    attempts: state.attempts + 1,
    trace: [
      ...state.trace,
      {
        node: "retrieve",
        detail: `retrieved ${results.length} document${results.length === 1 ? "" : "s"}`,
      },
    ],
  };
}

/**
 * The `grade` node.
 *
 * It looks at the retrieved documents and decides whether they are good
 * enough to answer the question. The rule is deliberately simple: the best
 * score has to reach `minScore`. A graph that cannot tell "good enough" from
 * "not good enough" cannot decide when to stop, and a stopping rule that
 * cannot be measured cannot be improved.
 */
export function gradeNode(
  state: GraphState,
  minScore: number = DEFAULT_MIN_SCORE,
): StateUpdate {
  const best = state.retrieved[0]?.score ?? 0;
  const enough = best >= minScore;
  return {
    enough,
    trace: [
      ...state.trace,
      {
        node: "grade",
        detail: enough
          ? `the best document scored ${best.toFixed(6)}, at or above ${minScore}`
          : `the best document scored ${best.toFixed(6)}, below ${minScore}`,
      },
    ],
  };
}

/**
 * The `generate` node.
 *
 * It builds the prompt with the shared prompt builder and replays the
 * recorded reply. The recorded reply is a recording, not a model call: the
 * lab needs no key and no network.
 */
export function generateNode(state: GraphState): StateUpdate {
  // The attempts ran out and no document was good enough: say so, with no prompt.
  if (!state.enough) {
    const attempts = state.attempts;
    return {
      answer: NO_ANSWER,
      trace: [
        ...state.trace,
        {
          node: "generate",
          detail: `gave up after ${attempts} attempt${attempts === 1 ? "" : "s"}`,
        },
      ],
    };
  }
  const parts: PromptParts = {
    role: "You are the Kestrel support assistant.",
    task:
      "Answer the question using only the retrieved context. If the " +
      "context does not answer it, say so.\n\n" +
      `Question: ${state.question}`,
    context: state.citations
      .map((citation) => `[${citation.chunkId}]\n${citation.text}`)
      .join("\n\n"),
    constraints: [
      "Use only the retrieved context.",
      "Cite the id of every chunk you used, in square brackets.",
      "Say so plainly when the context does not answer the question.",
    ],
    outputFormat: "A short paragraph, with the chunk ids in square brackets.",
  };
  const prompt: BuiltPrompt = buildPrompt(parts);
  const reply = REPLIES.find((entry) => entry.question === state.question);
  if (!reply) {
    throw new Error(
      `no recording for that question: ${state.question}. ` +
        "The lab replays recordings; it does not call a model.",
    );
  }
  return {
    answer: reply.answer,
    trace: [
      ...state.trace,
      {
        node: "generate",
        detail: `answered from ${prompt.tokens} prompt tokens`,
      },
    ],
  };
}

/**
 * The conditional edge out of `grade`.
 *
 * It is the decision the straight-line pipeline could not make. When the
 * documents are good enough, the graph generates and finishes. When they
 * are not, it retrieves again -- but only while it has attempts left. A
 * graph that can loop forever will, given a question it cannot answer.
 */
export function gradeEdge(
  state: GraphState,
  maxAttempts: number = DEFAULT_MAX_ATTEMPTS,
): "generate" | "retrieve" {
  if (state.enough) return "generate";
  if (state.attempts >= maxAttempts) return "generate";
  return "retrieve";
}

/**
 * The graph: the nodes, the edges and the order they run in.
 *
 * `nodes` is the node table, `edges` the fixed edges, and `conditionalEdges`
 * the ones that depend on the state. This is the shape LangGraph's
 * `StateGraph` takes, written out.
 */
export type GraphSpec = {
  nodes: Record<string, Node>;
  edges: { from: string; to: string }[];
  conditionalEdges: {
    from: string;
    to: string;
    decide: (state: GraphState) => string;
  }[];
};

/** The RAG graph. */
export function buildGraph(
  k: number = DEFAULT_K,
  minScore: number = DEFAULT_MIN_SCORE,
  maxAttempts: number = DEFAULT_MAX_ATTEMPTS,
): GraphSpec {
  return {
    nodes: {
      retrieve: (state) => retrieveNode(state, k),
      grade: (state) => gradeNode(state, minScore),
      generate: (state) => generateNode(state),
    },
    edges: [{ from: "retrieve", to: "grade" }],
    conditionalEdges: [
      {
        from: "grade",
        to: "generate",
        decide: (state) => gradeEdge(state, maxAttempts),
      },
    ],
  };
}

/**
 * Run the graph and return the final state.
 *
 * The graph starts at `retrieve`, follows the fixed edge to `grade`, and
 * then follows the conditional edge. The loop is bounded by `maxAttempts`,
 * so the run always ends.
 */
export function runGraph(
  question: string,
  options: {
    k?: number;
    minScore?: number;
    maxAttempts?: number;
  } = {},
): GraphState {
  const k = options.k ?? DEFAULT_K;
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const graph = buildGraph(k, minScore, maxAttempts);

  let state = initialState(question);
  let node = "retrieve";
  // An attempt is two steps, retrieve and grade, and the attempt counter bounds
  // the loop, so the run always terminates.
  for (let step = 0; step < 2 * Math.max(1, maxAttempts); step += 1) {
    const handler = graph.nodes[node];
    if (!handler) throw new Error(`the graph has no node called ${node}`);
    const update = handler(state);
    state = { ...state, ...update };

    if (node === "grade") {
      const edge = graph.conditionalEdges.find((e) => e.from === "grade");
      const next = edge ? edge.decide(state) : "generate";
      if (next === "generate") {
        state = { ...state, ...graph.nodes.generate?.(state) };
        return state;
      }
      node = "retrieve";
      continue;
    }

    const fixed = graph.edges.find((edge) => edge.from === node);
    node = fixed ? fixed.to : "generate";
  }
  // The loop is bounded, so this is only reached when the graph is built
  // with a broken edge table.
  throw new Error("the graph did not finish within its attempt budget");
}
