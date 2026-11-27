from __future__ import annotations

import asyncio
import runpy
from pathlib import Path

import pytest

EXAMPLES = Path(__file__).resolve().parents[1] / "examples"
PRIMERS = runpy.run_path(str(EXAMPLES / "appendix-d" / "primers.py"))
MATHS = runpy.run_path(str(EXAMPLES / "appendix-e" / "maths.py"))


def test_job_validation() -> None:
    assert PRIMERS["parse_job"]({"title": "  demo  ", "limit": 3}) == {
        "title": "demo",
        "limit": 3,
    }
    invalid: tuple[object, ...] = (
        None,
        [],
        {},
        {"title": " ", "limit": 1},
        {"title": "demo", "limit": True},
        {"title": "demo", "limit": 1.5},
        {"title": "demo", "limit": 0},
        {"title": "demo", "limit": 101},
    )
    for value in invalid:
        with pytest.raises(TypeError):
            PRIMERS["parse_job"](value)


def test_request_boundary() -> None:
    assert PRIMERS["handle_job"]("GET", {}) == {
        "status": 405,
        "body": {"error": "method not allowed"},
    }
    assert PRIMERS["handle_job"]("POST", {})["status"] == 400
    assert PRIMERS["handle_job"]("POST", {"title": "demo", "limit": 1}) == {
        "status": 200,
        "body": {"title": "demo", "limit": 1},
    }


def test_async_order_and_failure() -> None:
    async def label(i: int) -> str:
        return f"job-{i}"

    async def failure(_: int) -> str:
        raise RuntimeError("fixture failure")

    assert asyncio.run(PRIMERS["ordered_labels"]([2, 1], label)) == [
        "job-2",
        "job-1",
    ]
    with pytest.raises(RuntimeError, match="fixture failure"):
        asyncio.run(PRIMERS["ordered_labels"]([1], failure))


def test_transaction_commit_and_rollback() -> None:
    title = "O'Reilly'); DROP TABLE jobs; --"
    assert PRIMERS["database_demo"](title) == {"titles": [title], "audits": 1}
    assert PRIMERS["database_demo"]("discard me", True) == {
        "titles": [],
        "audits": 0,
    }


def test_group_means_keep_missing_values_missing() -> None:
    assert PRIMERS["group_means"](
        [
            {"group": "A", "score": 2},
            {"group": "A", "score": None},
            {"group": "A", "score": 4},
            {"group": "B", "score": None},
        ]
    ) == [
        {"group": "A", "rows": 3, "count": 2, "mean": 3},
        {"group": "B", "rows": 1, "count": 0, "mean": None},
    ]
    with pytest.raises(ValueError):
        PRIMERS["group_means"]([{"group": "A", "score": float("nan")}])


def test_last_logits_per_batch() -> None:
    assert PRIMERS["last_logits"](list(range(8)), [2, 2, 2]) == [
        [2, 3],
        [6, 7],
    ]
    with pytest.raises(ValueError):
        PRIMERS["last_logits"]([1, 2], [1, 2])
    with pytest.raises(ValueError):
        PRIMERS["last_logits"]([1, 2], [1, 2, 2])


def test_tensor_storage() -> None:
    assert PRIMERS["tensor_bytes"]([]) == 4
    assert PRIMERS["tensor_bytes"]([2, 0, 3]) == 0
    assert PRIMERS["tensor_bytes"]([2, 3, 4]) == 96
    with pytest.raises(ValueError):
        PRIMERS["tensor_bytes"]([-1])
    with pytest.raises(ValueError):
        PRIMERS["tensor_bytes"]([2**53 - 1], 4)


def test_linear_gradient_and_training() -> None:
    assert PRIMERS["loss_gradient"](0, 0) == {"loss": 9, "dw": -7, "db": -4}
    fit = PRIMERS["train"]()
    assert fit["w"] == pytest.approx(2, abs=1e-4)
    assert fit["b"] == pytest.approx(1, abs=1e-4)
    assert fit["loss"] < 1e-8
    assert PRIMERS["train"](0) == {"w": 0, "b": 0, "loss": 9}
    with pytest.raises(ValueError):
        PRIMERS["train"](-1)


def test_dot_and_stable_cosine() -> None:
    assert MATHS["dot"]([1, 2], [3, 4]) == 11
    assert MATHS["cosine"]([1, 0], [0, 1]) == 0
    assert MATHS["cosine"]([1e300, 0], [1e300, 1e300]) == pytest.approx(2**-0.5)
    with pytest.raises(ValueError):
        MATHS["cosine"]([0, 0], [1, 0])
    with pytest.raises(ValueError):
        MATHS["dot"]([1], [1, 2])


def test_stable_softmax_and_cross_entropy() -> None:
    probabilities = MATHS["softmax"]([1000, 1001, 1002])
    assert probabilities == MATHS["softmax"]([0, 1, 2])
    assert sum(probabilities) == pytest.approx(1)
    assert probabilities[2] == pytest.approx(0.6652409558)
    assert MATHS["cross_entropy"]([1000, -1000], 1) == 2000
    assert MATHS["cross_entropy"]([1000, 1001, 1002], 2) == pytest.approx(0.4076059644)
    with pytest.raises(ValueError):
        MATHS["softmax"]([])
    with pytest.raises(ValueError):
        MATHS["cross_entropy"]([1], 1)


def test_wilson_interval_boundaries() -> None:
    assert MATHS["wilson95"](8, 10) == pytest.approx((0.49016247, 0.94331785))
    assert MATHS["wilson95"](0, 10)[0] == pytest.approx(0)
    assert MATHS["wilson95"](10, 10)[1] == pytest.approx(1)
    with pytest.raises(ValueError):
        MATHS["wilson95"](0, 0)
    with pytest.raises(ValueError):
        MATHS["wilson95"](11, 10)


def test_paired_sign_test() -> None:
    assert MATHS["paired_sign_p"](9, 1) == 0.021484375
    assert MATHS["paired_sign_p"](1, 9) == MATHS["paired_sign_p"](9, 1)
    assert MATHS["paired_sign_p"](0, 0) == 1
    assert MATHS["paired_sign_p"](5, 5) == 1
    with pytest.raises(ValueError):
        MATHS["paired_sign_p"](1001, 0)


def test_pass_estimators() -> None:
    estimates = MATHS["pass_estimates"](10, 8, 2)
    assert estimates["atLeastOne"] == pytest.approx(44 / 45)
    assert estimates["all"] == pytest.approx(28 / 45)
    assert MATHS["pass_estimates"](10, 0, 2) == {"atLeastOne": 0, "all": 0}
    assert MATHS["pass_estimates"](10, 10, 2) == {"atLeastOne": 1, "all": 1}
    with pytest.raises(ValueError):
        MATHS["pass_estimates"](2, 1, 3)


def test_undefined_classification_metrics() -> None:
    assert MATHS["classification_metrics"]([0, 0], [0, 0]) == {
        "tp": 0,
        "fp": 0,
        "fn": 0,
        "tn": 2,
        "precision": None,
        "recall": None,
        "f1": None,
        "accuracy": 1,
    }
    with pytest.raises(ValueError):
        MATHS["classification_metrics"]([0], [])


def test_group_splits_and_train_only_scaling() -> None:
    assert MATHS["group_split"](["a", "a", "b", "c", "d"], ["c"], ["d"]) == {
        "train": [0, 1, 2],
        "validation": [3],
        "test": [4],
    }
    with pytest.raises(ValueError):
        MATHS["group_split"](["a", "b", "c"], ["b"], ["b"])
    with pytest.raises(ValueError):
        MATHS["group_split"](["a", "b", "c"], ["unknown"], ["c"])
    assert MATHS["transform"]([100], MATHS["fit_standardizer"]([1, 3])) == [98]
    assert MATHS["fit_standardizer"]([2, 2]) == {"mean": 2, "scale": 1}
    with pytest.raises(ValueError):
        MATHS["fit_standardizer"]([])


def test_gradient_descent() -> None:
    assert MATHS["descent"](0.25, 3) == [0, 1.5, 2.25, 2.625]
    assert MATHS["descent"](0.25, 0) == [0]
    with pytest.raises(ValueError):
        MATHS["descent"](0, 3)


def test_appendix_d_recorded_output_and_track_parity() -> None:
    import subprocess
    import sys

    path = EXAMPLES / "appendix-d" / "primers.py"
    result = subprocess.run(
        [sys.executable, str(path)], capture_output=True, text=True, timeout=10, check=True
    )
    expected = (EXAMPLES / "appendix-d" / "primers.txt").read_text()
    assert result.stdout == expected
    assert not result.stderr
    ts_track = EXAMPLES.parent.parent / "ts" / "examples" / "appendix-d" / "primers.txt"
    assert expected == ts_track.read_text()


def test_appendix_d_kestrel_acl_query_expectation() -> None:
    # The SQL on the page: tenant filter AND array overlap with the reader's groups.
    import json

    path = EXAMPLES.parent.parent / "shared" / "kestrel" / "documents.jsonl"
    # Every generated JSONL opens with a '#' synthetic-fiction comment line.
    lines = [line for line in path.read_text().splitlines() if not line.startswith("# ")]
    rows = [json.loads(line) for line in lines]
    visible = sorted(
        r["id"]
        for r in rows
        if r["tenant_id"] == "kestrel-platform" and set(r["access_groups"]) & {"engineering"}
    )
    assert visible == ["KES-DOC-001", "KES-DOC-002", "KES-DOC-008"]


def test_pass_at_k_matches_unbiased_estimator() -> None:
    from math import comb

    assert MATHS["pass_estimates"](10, 3, 1)["atLeastOne"] == pytest.approx(0.3)
    assert MATHS["pass_estimates"](10, 3, 5)["atLeastOne"] == pytest.approx(
        1 - comb(7, 5) / comb(10, 5)
    )
    assert MATHS["pass_estimates"](10, 3, 5)["atLeastOne"] == pytest.approx(
        0.9166666667
    )
    for n in range(1, 13):
        for c in range(n + 1):
            for k in range(1, n + 1):
                exact = 1 - comb(n - c, k) / comb(n, k)
                assert MATHS["pass_estimates"](n, c, k)["atLeastOne"] == pytest.approx(
                    exact, abs=1e-12
                )
                assert MATHS["pass_estimates"](n, c, k)["all"] == pytest.approx(
                    comb(c, k) / comb(n, k), abs=1e-12
                )


def test_softmax_agrees_with_chapter_5_recorded_fixture() -> None:
    recorded = (EXAMPLES / "05" / "temperature.txt").read_text(encoding="utf-8")
    row = next(line for line in recorded.splitlines() if line.startswith("T=1 "))
    shown = [float(part) for part in row.split()[2::2]]
    assert [round(p, 3) for p in MATHS["softmax"]([3, 2, 1, 0, -1])] == shown


def test_logistic_regression_learns_and_lowers_loss() -> None:
    xs = [[0], [1], [2], [3], [4], [5]]
    ys = [0, 0, 1, 0, 1, 1]
    fit = MATHS["logistic_fit"](xs, ys, 0.5, 300)
    assert fit["losses"][0] == pytest.approx(0.6931471806)
    assert fit["losses"][-1] < fit["losses"][0]
    assert all(b <= a + 1e-12 for a, b in zip(fit["losses"], fit["losses"][1:]))
    assert fit["weights"][0] > 0
    assert MATHS["logistic_fit"](xs, ys, 0.5, 0)["weights"] == [0]
    assert (
        MATHS["predict_proba"]([[0]], fit)[0]
        < 0.5
        < MATHS["predict_proba"]([[5]], fit)[0]
    )
    assert MATHS["predict_proba"]([[1e6], [-1e6]], fit) == [1, 0]
    for bad in (
        lambda: MATHS["logistic_fit"]([], [], 0.5, 1),
        lambda: MATHS["logistic_fit"]([[1], [2]], [0], 0.5, 1),
        lambda: MATHS["logistic_fit"]([[1], [2, 3]], [0, 1], 0.5, 1),
        lambda: MATHS["logistic_fit"]([[1], [2]], [0, 2], 0.5, 1),
        lambda: MATHS["logistic_fit"]([[1], [2]], [0, 1], 0, 1),
    ):
        with pytest.raises(ValueError):
            bad()


def test_appendix_e_recorded_output_matches_both_languages(
    capsys: pytest.CaptureFixture[str],
) -> None:
    MATHS["demo"]()
    printed = capsys.readouterr().out
    py_record = (EXAMPLES / "appendix-e" / "maths.txt").read_text(encoding="utf-8")
    ts_record = (
        EXAMPLES.parent.parent / "ts" / "examples" / "appendix-e" / "maths.txt"
    ).read_text(encoding="utf-8")
    assert printed == py_record == ts_record
