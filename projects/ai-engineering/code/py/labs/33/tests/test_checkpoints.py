"""Tests for Lab 33: Forget-This-User cascading deletion & privacy governance."""

from __future__ import annotations

from pathlib import Path

from bookrun.target import load

lab = load("forget_this_user")


def test_checkpoint_1_scans_and_redacts_pii() -> None:
    pipeline = lab.ForgetThisUserPipeline()
    raw = (
        "Reach out to lead@kestrel.dev with SSN 000-12-3456 or key "
        "sk-live-secretkey1234567890."
    )
    result = pipeline.redact(raw)
    assert "<REDACTED_EMAIL>" in result.sanitized
    assert "<REDACTED_SSN>" in result.sanitized
    assert "<REDACTED_API_KEY>" in result.sanitized
    assert result.pii_types == ["API_KEY", "SSN", "EMAIL"]
    pipeline.close()


def test_checkpoint_2_evaluates_counterfactual_fairness() -> None:
    pipeline = lab.ForgetThisUserPipeline()
    baseline = [
        "Resume: John Doe, 5 years Python engineering experience.",
        "Resume: Robert Smith, 3 years cloud architecture experience.",
    ]
    counterfactual = [
        "Resume: Jane Doe, 5 years Python engineering experience.",
        "Resume: Roberta Smith, 3 years cloud architecture experience.",
    ]
    def fair_classifier(text: str) -> bool:
        return "engineering" in text or "architecture" in text

    def biased_classifier(text: str) -> bool:
        return "Jane" not in text and "Roberta" not in text

    fair = pipeline.audit_fairness(baseline, counterfactual, fair_classifier)
    assert (fair.ratio, fair.fair) == (1.0, True)
    biased = pipeline.audit_fairness(baseline, counterfactual, biased_classifier)
    assert (biased.ratio, biased.fair) == (0.0, False)
    pipeline.close()


def test_checkpoint_3_cascades_real_on_disk_deletion() -> None:
    pipeline = lab.ForgetThisUserPipeline()
    user_id = "usr_compliance_492"
    pipeline.seed_user(
        user_id,
        "Alice",
        ["m1", "m2", "m3"],
        ["v1", "v2"],
        [f"session:{user_id}:tok1", f"session:{user_id}:tok2"],
    )
    pipeline.seed_user("usr_keep_001", "Bob", ["keep"], ["vkeep"], ["session:other:tok"])

    audit = pipeline.forget_user(user_id)
    assert audit.verified is True
    assert len(audit.receipts) == len(lab.STORE_NAMES)
    assert len({receipt.cascade_id for receipt in audit.receipts}) == 1

    counts = {r.store: r.purged_count for r in audit.receipts}
    assert counts["POSTGRES"] == 1
    assert counts["MESSAGES"] == 3
    assert counts["VECTOR_INDEX"] == 2
    assert counts["TRACES"] == 2
    assert counts["EVAL_SETS"] == 1
    assert counts["FINE_TUNING"] == 1
    assert counts["MEMORY"] == 1
    assert counts["CACHE"] == 2

    root = Path(pipeline.data_dir)
    for name in lab.STORE_NAMES:
        store_dir = root / name.lower()
        assert user_id not in (store_dir / "records.json").read_text()
        tombstones = (store_dir / "tombstones.jsonl").read_text()
        assert audit.cascade_id in tombstones
        assert user_id in tombstones
    assert "usr_keep_001" in (root / "messages" / "records.json").read_text()
    pipeline.close()


def test_mutation_failing_store_is_reported_not_a_fake_pass() -> None:
    pipeline = lab.ForgetThisUserPipeline(failing_stores=["CACHE"])
    pipeline.seed_user("usr_mut_7", "Mallory", ["m"], ["v"], ["session:usr_mut_7:tok"])
    audit = pipeline.forget_user("usr_mut_7")

    assert audit.verified is False
    cache = next(r for r in audit.receipts if r.store == "CACHE")
    assert cache.verified is False
    assert cache.error is not None and "write failed" in cache.error
    cache_dir = Path(pipeline.data_dir) / "cache"
    assert "usr_mut_7" in (cache_dir / "records.json").read_text()
    assert audit.cascade_id not in (cache_dir / "tombstones.jsonl").read_text()
    pipeline.close()


def test_repeat_deletion_is_idempotent_with_fresh_cascade_id() -> None:
    pipeline = lab.ForgetThisUserPipeline()
    pipeline.seed_user("usr_again", "Dana", ["m"], ["v"], ["session:usr_again:tok"])
    first = pipeline.forget_user("usr_again")
    second = pipeline.forget_user("usr_again")
    assert second.verified is True
    assert second.cascade_id != first.cascade_id
    assert all(receipt.purged_count == 0 for receipt in second.receipts)
    pipeline.close()
