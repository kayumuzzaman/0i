/**
 * Exercise 15.3, the reference solution: measure contextual retrieval.
 */

import { type RankedQuery, recallAtK } from "../../../shared/metrics/index.ts";
import {
  buildIndex,
  type Corpus,
  type CorpusDocument,
  chunk,
  embed,
  hashVector,
  searchIndex,
} from "../../../shared/retrieval/index.ts";

/** What `compareContextualRetrieval` found. */
export type ContextualComparisonReport = {
  questions: number;
  k: number;
  plainRecallAtK: number;
  contextualRecallAtK: number;
};

/**
 * The one-line summary of a document: its title and its first sentence.
 *
 * The same rule the Chapter 15 lab uses, rebuilt here because this exercise
 * is about *measuring* the technique, not about importing the lab's own
 * implementation of it.
 */
function summarizeDocument(document: { title: string; text: string }): string {
  const body = document.text.trim();
  const withoutTitle = body.startsWith(`${document.title}\n`)
    ? body.slice(document.title.length + 1).trim()
    : body;
  const match = /[.!?](?:\s|$)/.exec(withoutTitle);
  const firstSentence =
    match === null
      ? withoutTitle.trim()
      : withoutTitle.slice(0, match.index + 1).trim();
  return `${document.title}: ${firstSentence}`;
}

/** Build a chunk-level index over the corpus, with or without the contextual summary. */
function buildChunkIndex(
  documents: CorpusDocument[],
  chunkSize: number,
  overlap: number,
  contextual: boolean,
): { index: ReturnType<typeof buildIndex>; docIdByChunk: Map<string, string> } {
  const vectors: number[][] = [];
  const ids: string[] = [];
  const docIdByChunk = new Map<string, string>();
  for (const document of documents) {
    const summary = contextual ? summarizeDocument(document) : "";
    const pieces = chunk(document.text, {
      chunkSize,
      overlap,
      documentId: document.id,
    });
    for (const piece of pieces) {
      const text = contextual ? `${summary}\n${piece.text}` : piece.text;
      // Chunk text is not in the corpus. `hashVector` is the documented
      // generator of the corpus vectors, and it is exactly what `embed`
      // returns for a text the corpus does not hold; calling it directly says
      // that a chunk is hashed on its own words. (An earlier `embed` returned
      // the nearest stored vector instead, often the whole document's or a
      // held-out question's.)
      vectors.push(hashVector(text));
      ids.push(piece.id);
      docIdByChunk.set(piece.id, document.id);
    }
  }
  return { index: buildIndex(vectors, ids), docIdByChunk };
}

/** Search a chunk-level index and return the first `k` *distinct documents*. */
function rankedDocuments(
  index: ReturnType<typeof buildIndex>,
  docIdByChunk: Map<string, string>,
  query: number[],
  k: number,
): string[] {
  const hits = searchIndex(index, query, index.ids.length);
  const seen = new Set<string>();
  const ranked: string[] = [];
  for (const hit of hits) {
    const docId = docIdByChunk.get(hit.id);
    if (docId === undefined || seen.has(docId)) continue;
    seen.add(docId);
    ranked.push(docId);
    if (ranked.length >= k) break;
  }
  return ranked;
}

/**
 * Measure recall@k on the corpus's held-out questions, once with plain
 * chunks and once with contextual chunks, and report both.
 */
export function compareContextualRetrieval(
  corpus: Corpus,
  options: { k?: number; chunkSize?: number; overlap?: number } = {},
): ContextualComparisonReport {
  const k = options.k ?? 5;
  const chunkSize = options.chunkSize ?? 60;
  const overlap = options.overlap ?? 10;

  const testQuestions = corpus.questions.filter(
    (question) => question.split === "test",
  );

  const plain = buildChunkIndex(corpus.documents, chunkSize, overlap, false);
  const contextual = buildChunkIndex(
    corpus.documents,
    chunkSize,
    overlap,
    true,
  );

  const plainQueries: RankedQuery[] = [];
  const contextualQueries: RankedQuery[] = [];
  for (const question of testQuestions) {
    const queryVector = embed(question.text);
    plainQueries.push({
      ranked: rankedDocuments(plain.index, plain.docIdByChunk, queryVector, k),
      relevant: question.relevantDocIds,
    });
    contextualQueries.push({
      ranked: rankedDocuments(
        contextual.index,
        contextual.docIdByChunk,
        queryVector,
        k,
      ),
      relevant: question.relevantDocIds,
    });
  }

  return {
    questions: testQuestions.length,
    k,
    plainRecallAtK: recallAtK(plainQueries, k),
    contextualRecallAtK: recallAtK(contextualQueries, k),
  };
}
