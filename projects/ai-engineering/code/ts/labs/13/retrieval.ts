/**
 * The one place Chapter 13's lab imports its retrieval layer from.
 *
 * ## Why this file exists
 *
 * M5's shared retrieval layer lives at `code/ts/shared/retrieval/`, owned by
 * the M5 controller task (R24). Chapter 13 calls it and never edits it. This
 * module is the single import site: every other file in this lab imports
 * `buildIndex`, `searchIndex`, `applyAccessFilter` and `cosineSimilarity`
 * from here, never from `../../shared/retrieval/index.ts` directly, so a
 * future change to the import path is one line here and not a hunt through
 * the lab, the exercises and the examples.
 *
 * ## What this is *not*
 *
 * This is **not** a second implementation. Every name below is the shared
 * function itself, re-exported under the name this lab's tests expect. A
 * chapter that writes its own copy of the index, the search or the access
 * filter is a Critical finding (R24): a reader moving between Chapter 12,
 * 13, 14 and 15 would meet two different numbers for the same query.
 *
 * The Python twin is `code/py/labs/13/retrieval.py`, and the two re-export
 * the same shared module.
 */

export {
  type AccessFilterOptions,
  applyAccessFilter,
  buildCorpusIndex,
  buildIndex,
  type Corpus,
  type CorpusDocument,
  type CorpusQuestion,
  cosineSimilarity,
  DIMENSIONS,
  embed,
  loadCorpus,
  type RetrieveOptions,
  retrieve,
  type ScoredId,
  searchIndex,
  type VectorIndex,
} from "../../shared/retrieval/index.ts";
