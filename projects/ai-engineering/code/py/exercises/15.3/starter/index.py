"""Exercise 15.3 (stretch): measure contextual retrieval.

Contextual retrieval prepends a one-line summary of the document to each
chunk, before the chunk is embedded, so a chunk that would otherwise read
as an orphaned fragment ("2. Verify backward-compatible schema use.")
carries the document's own topic with it ("Atlas rollback runbook: 2.
Verify backward-compatible schema use.").

YOUR TASK: build the index both ways -- with the summary prepended, and
without it -- and measure recall@k on both, so you can see the technique's
effect rather than take the chapter's word for it.

You are not writing your own chunker, embedder or search: ``chunk``,
``embed`` (for questions), ``hashVector`` (for chunk texts -- the generator of
the corpus vectors, and what ``embed`` returns for any text the corpus does not
hold), ``buildIndex``, ``searchIndex`` and
``recallAtK`` all come from the shared layers. Your job is the comparison.
"""

from __future__ import annotations

from typing import TypedDict

from shared.retrieval import Corpus


class ContextualComparisonReport(TypedDict):
    """What ``compareContextualRetrieval`` found."""

    questions: int
    k: int
    plainRecallAtK: float
    contextualRecallAtK: float


class ContextualOptions(TypedDict, total=False):
    k: int
    chunkSize: int
    overlap: int


def compareContextualRetrieval(
    corpus: Corpus,
    options: ContextualOptions | None = None,
) -> ContextualComparisonReport:
    """Measure recall@k on the corpus's held-out questions, once with plain
    chunks and once with contextual chunks, and report both.

    - Every document in ``corpus["documents"]`` is chunked with ``chunk``,
      once plainly and once with its one-line summary (its title, a colon,
      and its first sentence) prepended to every chunk's text before it is
      embedded with ``hashVector``.
    - Each chunk's embedding stands in for its *document* in the index: a
      chunk's search result counts as a hit for
      ``question["relevantDocIds"]`` when the chunk's document id is in
      that list.
    - Only the corpus's ``"test"`` split is measured -- the held-out split,
      per Chapter 15's rule that nothing is measured on data that trained
      or tuned anything.
    """
    raise NotImplementedError("Implement compareContextualRetrieval")
