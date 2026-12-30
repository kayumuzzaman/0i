"""Exercise 14.3's tests. The TypeScript twin is in ``code/ts/exercises/14.3/tests/``.

The graph is exercised through the state it produces, so the tests read the
trace: the nodes it ran, in order, and how many times it retrieved.
"""

from __future__ import annotations

import pytest

from bookrun.target import load

target = load("index")

initial_state = target.initial_state
retrieve_node = target.retrieve_node
grade_node = target.grade_node
grade_edge = target.grade_edge
build_graph = target.build_graph
run_graph = target.run_graph

QUESTION = target.REPLIES[0]["question"]


def test_the_graph_starts_with_an_empty_state_and_the_question() -> None:
    state = initial_state(QUESTION)
    assert state["question"] == QUESTION
    assert state["retrieved"] == []
    assert state["citations"] == []
    assert state["enough"] is False
    assert state["attempts"] == 0
    assert state["answer"] == ""
    assert state["trace"] == []


def test_the_retrieve_node_fills_the_state_and_counts_the_attempt() -> None:
    state = initial_state(QUESTION)
    update = retrieve_node(state, 3)
    assert len(update["retrieved"]) == 3
    assert len(update["citations"]) == 3
    assert update["attempts"] == 1
    assert update["citations"][0]["chunkId"] == "KES-DOC-028-0"
    assert update["trace"][0]["node"] == "retrieve"


def test_the_grade_node_decides_whether_the_documents_are_good_enough() -> None:
    state = initial_state(QUESTION)
    filled = {**state, **retrieve_node(state, 3)}

    # The best document for this question scores 0.310087.
    good = grade_node(filled, 0.3)
    assert good["enough"] is True
    # The node appends its step to the trace the retrieve node left.
    assert [step["node"] for step in good["trace"]] == ["retrieve", "grade"]

    bad = grade_node(filled, 0.9)
    assert bad["enough"] is False


def test_the_conditional_edge_sends_a_good_retrieval_to_generate_and_a_bad_one_back() -> None:
    state = initial_state(QUESTION)
    filled = {**state, **retrieve_node(state, 3)}

    enough = {**filled, **grade_node(filled, 0.3)}
    assert grade_edge(enough, 2) == "generate"

    not_enough = {**filled, **grade_node(filled, 0.9)}
    assert grade_edge(not_enough, 2) == "retrieve"

    # With no attempts left, the graph stops retrying, and generate says that it gave up.
    spent = {**not_enough, "attempts": 2}
    assert grade_edge(spent, 2) == "generate"


def test_the_graph_runs_retrieve_grade_generate_when_the_retrieval_is_good() -> None:
    state = run_graph(QUESTION, min_score=0.3)
    assert [step["node"] for step in state["trace"]] == [
        "retrieve",
        "grade",
        "generate",
    ]
    assert state["attempts"] == 1
    assert state["enough"] is True
    assert len(state["answer"]) > 0
    assert len(state["citations"]) == 3


def test_the_graph_retries_and_the_loop_is_bounded() -> None:
    state = run_graph(QUESTION, min_score=0.9, max_attempts=2)
    assert [step["node"] for step in state["trace"]] == [
        "retrieve",
        "grade",
        "retrieve",
        "grade",
        "generate",
    ]
    assert state["attempts"] == 2
    assert state["enough"] is False
    # It ends in an honest failure: no answer built from documents that were not good enough.
    assert state["answer"] == target.NO_ANSWER
    assert state["trace"][-1]["detail"] == "gave up after 2 attempts"


def test_the_graph_can_use_every_attempt_it_was_given() -> None:
    state = run_graph(QUESTION, min_score=0.9, max_attempts=5)
    assert state["attempts"] == 5
    assert state["answer"] == target.NO_ANSWER


def test_one_attempt_means_one_retrieval() -> None:
    state = run_graph(QUESTION, min_score=0.9, max_attempts=1)
    assert state["attempts"] == 1
    assert [step["node"] for step in state["trace"]] == [
        "retrieve",
        "grade",
        "generate",
    ]


def test_the_graphs_table_has_the_three_nodes_and_the_two_kinds_of_edge() -> None:
    graph = build_graph(3, 0.3, 2)
    assert sorted(graph["nodes"].keys()) == ["generate", "grade", "retrieve"]
    assert graph["edges"] == [{"from": "retrieve", "to": "grade"}]
    assert len(graph["conditionalEdges"]) == 1
    assert graph["conditionalEdges"][0]["from"] == "grade"


def test_a_question_nobody_recorded_is_an_error_not_a_guess() -> None:
    with pytest.raises(ValueError, match="no recording"):
        run_graph("a question nobody recorded")
