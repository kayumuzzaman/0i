"""Lab 27 Checkpoint Tests (Python).

Mirrors code/ts/labs/27/tests/checkpoints.test.ts name for name and assertion for assertion.
"""

from __future__ import annotations

import pytest

from bookrun.target import load

lab_mod = load("curator")


def test_checkpoint_1_ingests_raw_pairs_and_converts_to_chatml() -> None:
    sample1 = {
        "id": "conv-1",
        "messages": [
            {"role": "system", "content": "You are a helpful tutor."},
            {"role": "user", "content": "What is distillation?"},
            {"role": "assistant", "content": "Distillation transfers knowledge from teacher to student."},
        ],
    }

    sample2 = {
        "id": "conv-2",
        "messages": [
            {"role": "user", "content": "Explain LoRA in one sentence."},
            {"role": "assistant", "content": ""},
            {"role": "assistant", "content": "LoRA freezes weights and trains low-rank adapters."},
        ],
    }

    sample3_duplicate = {
        "id": "conv-3-dup",
        "messages": [
            {"role": "system", "content": "You are a helpful tutor."},
            {"role": "user", "content": "What is distillation?"},
            {"role": "assistant", "content": "Distillation transfers knowledge from teacher to student."},
        ],
    }

    sample4_empty = {
        "id": "conv-4-empty",
        "messages": [
            {"role": "user", "content": "   "},
            {"role": "assistant", "content": ""},
        ],
    }

    curator = lab_mod.DatasetCurator()
    result = curator.ingest_and_curate([sample1, sample2, sample3_duplicate, sample4_empty])

    assert len(result["cleaned"]) == 2
    assert result["removed_count"] == 2
    assert len(result["chatml"]) == 2

    chatml0 = result["chatml"][0]
    assert "<|im_start|>system\nYou are a helpful tutor.<|im_end|>" in chatml0
    assert "<|im_start|>user\nWhat is distillation?<|im_end|>" in chatml0
    assert "<|im_start|>assistant\nDistillation transfers knowledge from teacher to student.<|im_end|>" in chatml0

    assert len(result["cleaned"][1]["messages"]) == 2
    assert "<|im_start|>assistant\n<|im_end|>" not in result["chatml"][1]


def test_checkpoint_2_validates_schema_and_performs_train_val_split() -> None:
    sample1 = {
        "id": "conv-1",
        "messages": [
            {"role": "system", "content": "You are a helpful tutor."},
            {"role": "user", "content": "What is distillation?"},
            {"role": "assistant", "content": "Distillation transfers knowledge from teacher to student."},
        ],
    }

    sample4_empty = {
        "id": "conv-4-empty",
        "messages": [
            {"role": "user", "content": "   "},
            {"role": "assistant", "content": ""},
        ],
    }

    curator = lab_mod.DatasetCurator()

    assert curator.validate_schema(sample1) is True
    assert curator.validate_schema(sample4_empty) is False

    missing_assistant = {
        "messages": [{"role": "user", "content": "Hello"}],
    }
    assert curator.validate_schema(missing_assistant) is False

    missing_user = {
        "messages": [
            {"role": "system", "content": "System prompt"},
            {"role": "assistant", "content": "How can I help?"},
        ],
    }
    assert curator.validate_schema(missing_user) is False

    samples = [
        {
            "id": f"sample-{i}",
            "messages": [
                {"role": "user", "content": f"Question {i}"},
                {"role": "assistant", "content": f"Answer {i}"},
            ],
        }
        for i in range(10)
    ]

    split1 = curator.split_train_val(samples, 0.8, 42)
    split2 = curator.split_train_val(samples, 0.8, 42)

    assert len(split1["train"]) == 8
    assert len(split1["val"]) == 2
    assert [s["id"] for s in split1["train"]] == [s["id"] for s in split2["train"]]
    assert [s["id"] for s in split1["val"]] == [s["id"] for s in split2["val"]]


def test_checkpoint_3_evaluates_distillation_loss_correctly() -> None:
    curator = lab_mod.DatasetCurator()

    student_logits = [2.0, 1.0, 0.1]
    teacher_logits = [3.0, 1.5, 0.2]
    target_label = 0
    temperature = 2.0
    alpha = 0.5

    loss = curator.evaluate_distillation_loss(
        student_logits,
        teacher_logits,
        target_label,
        temperature,
        alpha,
    )

    assert loss["ce_loss"] == pytest.approx(0.417, abs=1e-3)
    assert loss["kl"] == pytest.approx(0.0148, abs=1e-3)
    assert loss["scaled_kl"] == pytest.approx(0.0592, abs=1e-3)
    assert loss["total_loss"] == pytest.approx(0.2381, abs=1e-3)


def test_checkpoint_4_runs_genuine_distillation_loop() -> None:
    teacher = lab_mod.DeterministicTeacher(vocab_size=6, hidden_dim=6, seed=3)
    samples = [{"input": [i % 6, (i + 1) % 6], "target": i % 6} for i in range(8)]

    run = lab_mod.run_distillation_loop(samples, teacher, 12, 0.5, 2.0, 0.5)
    assert len(run["loss_history"]) == 12
    assert run["final_loss"] < run["loss_history"][0]
    assert run["converged"] is True

    assert teacher.logits([1, 2]) == teacher.logits([1, 2])
    again = lab_mod.run_distillation_loop(samples, teacher, 12, 0.5, 2.0, 0.5)
    assert again["loss_history"] == run["loss_history"]

    other = lab_mod.DeterministicTeacher(vocab_size=6, hidden_dim=6, seed=17)
    assert other.logits([1, 2]) != teacher.logits([1, 2])
    shifted = lab_mod.run_distillation_loop(samples, other, 12, 0.5, 2.0, 0.5)
    assert shifted["loss_history"] != run["loss_history"]
