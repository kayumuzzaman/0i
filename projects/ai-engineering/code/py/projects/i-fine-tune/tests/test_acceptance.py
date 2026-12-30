"""Project I's acceptance tests: everything that does not need a GPU.

The training, inference and merge steps need torch, transformers, peft and trl
and a model download; none of that is installed for the book, so those scripts
are only compiled and read here. Everything else (the data, the template
split, the scoring, the arithmetic) runs and is checked against the book's
Kestrel tickets.

The one test marked ``local`` compares the stub template with the real Qwen2.5
tokenizer. It needs ``transformers``, ``jinja2`` (which ``transformers`` renders
the template with, but does not install) and the download, and is deselected by
default; run it from ``code/py`` with ``-m local`` in an environment that has them.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from bookrun.target import load

data = load("data")
template = load("template")
evaluate = load("evaluate")
config = load("config")

FOLDER = Path(os.environ["BOOK_TARGET"]).resolve()
PROJECT = FOLDER.parent

TICKETS: list[dict[str, Any]] = data.load_tickets()
SPLITS: dict[str, list[dict[str, Any]]] = data.prepare(TICKETS)


# --- step 1: the data ---------------------------------------------------------


def test_prepare_keeps_one_copy_of_each_ticket() -> None:
    assert {s: len(t) for s, t in SPLITS.items()} == {"train": 700, "validation": 150, "test": 150}, (
        "every Kestrel ticket has a twin with the same text: 1,400 / 300 / 300 become 700 / 150 / 150"
    )
    for tickets in SPLITS.values():
        keys = [data.text_key(t) for t in tickets]
        assert len(keys) == len(set(keys))


def test_the_prompt_is_the_subject_and_body_and_the_answer_is_the_gold_labels() -> None:
    for ticket in SPLITS["train"][:50]:
        record = data.to_record(ticket)
        assert record["prompt"] == [
            {"role": "system", "content": data.SYSTEM},
            {"role": "user", "content": f"Subject: {ticket['subject']}\n\n{ticket['body']}"},
        ], "nothing but the subject and the body reaches the model"
        [reply] = record["completion"]
        assert reply["role"] == "assistant"
        assert json.loads(reply["content"]) == ticket["labels"]


def test_no_family_and_no_text_is_in_two_splits() -> None:
    families = {s: {t["family_id"] for t in tickets} for s, tickets in SPLITS.items()}
    assert not families["train"] & (families["validation"] | families["test"])
    texts = {s: {data.text_key(t) for t in tickets} for s, tickets in SPLITS.items()}
    assert not texts["train"] & (texts["validation"] | texts["test"])


def test_a_training_ticket_that_copies_a_held_out_ticket_is_refused() -> None:
    test_ticket = SPLITS["test"][0]
    copy = {**test_ticket, "id": "KES-TICKET-COPY", "split": "train", "family_id": "KES-FAMILY-COPY"}
    with pytest.raises(ValueError):
        data.prepare([*TICKETS, copy])


def test_the_records_are_written_as_jsonl(tmp_path: Path) -> None:
    n = data.write_jsonl((data.to_record(t) for t in SPLITS["validation"]), tmp_path / "v.jsonl")
    lines = (tmp_path / "v.jsonl").read_text(encoding="utf-8").splitlines()
    assert n == len(lines) == 150
    assert set(json.loads(lines[0])) == {"prompt", "completion"}


# --- step 2: the template -----------------------------------------------------


def test_only_the_reply_and_its_end_marker_are_trained() -> None:
    ticket = SPLITS["train"][0]
    split = template.split_record(template.StubQwenTokenizer(), data.to_record(ticket))
    assert split["prompt"].startswith("<|im_start|>system\n" + data.SYSTEM)
    assert split["prompt"].endswith("<|im_start|>assistant\n")
    assert split["completion"] == data.answer(ticket["labels"]) + "<|im_end|>\n"


def test_a_conversation_without_a_system_turn_gets_the_templates_default() -> None:
    record = data.to_record(SPLITS["train"][0])
    record["prompt"] = record["prompt"][1:]
    split = template.split_record(template.StubQwenTokenizer(), record)
    assert split["prompt"].startswith(f"<|im_start|>system\n{template.DEFAULT_SYSTEM}<|im_end|>\n")


def test_a_template_that_rewrites_earlier_turns_is_refused() -> None:
    class Rewriting:
        def apply_chat_template(
            self, conversation: list[dict[str, str]], tokenize: bool = True, add_generation_prompt: bool = False
        ) -> str:
            text = str(template.StubQwenTokenizer().apply_chat_template(conversation, False, add_generation_prompt))
            return text if add_generation_prompt else text.replace("Subject: ", "")

    with pytest.raises(ValueError):
        template.split_record(Rewriting(), data.to_record(SPLITS["train"][0]))


# --- step 4: the scoring ------------------------------------------------------


GOLD = {str(t["id"]): dict(t["labels"]) for t in SPLITS["test"]}


def test_only_a_bare_json_object_with_allowed_values_is_a_prediction() -> None:
    good = '{"category":"bug","priority":"P2","route":"engineering"}'
    assert evaluate.parse_prediction(good) == {"category": "bug", "priority": "P2", "route": "engineering"}
    assert evaluate.parse_prediction(f" {good}\n") is not None, "surrounding whitespace is not a format error"
    for bad in (
        f"```json\n{good}\n```",
        f"Category: bug. {good}",
        '{"category":"bug","priority":"urgent","route":"engineering"}',
        '{"category":"bug","priority":"P2"}',
        "[1, 2]",
    ):
        assert evaluate.parse_prediction(bad) is None, bad


def test_perfect_replies_score_one_everywhere() -> None:
    replies = {tid: json.dumps(labels) for tid, labels in GOLD.items()}
    s = evaluate.score(replies, GOLD)
    assert s["n"] == 150
    assert s["invalid"] == 0
    assert s["exact"] == 1
    assert s["accuracy"] == {"category": 1.0, "priority": 1.0, "route": 1.0}
    assert s["macroF1"] == {"category": 1.0, "priority": 1.0, "route": 1.0}


def test_an_invalid_reply_is_wrong_on_every_field_and_counted() -> None:
    replies = {tid: json.dumps(labels) for tid, labels in GOLD.items()}
    first = next(iter(GOLD))
    replies[first] = "I think this is a bug."
    s = evaluate.score(replies, GOLD)
    assert s["invalid"] == pytest.approx(1 / 150)
    assert s["exact"] == pytest.approx(149 / 150)
    assert s["accuracy"]["category"] == pytest.approx(149 / 150)
    # The invalid reply costs its true class one of its 30 in recall, and the
    # macro average is over the five real classes, not the invalid column too.
    assert s["macroF1"]["category"] == pytest.approx((4 + 58 / 59) / 5)


def test_macro_f1_does_not_let_one_class_hide_the_others() -> None:
    always_bug = {tid: '{"category":"bug","priority":"P2","route":"engineering"}' for tid in GOLD}
    s = evaluate.score(always_bug, GOLD)
    # 30 of the 150 test tickets are bugs: accuracy 0.2, F1 of bug 2*30/(2*30+120) = 1/3, others 0.
    assert s["accuracy"]["category"] == pytest.approx(0.2)
    assert s["macroF1"]["category"] == pytest.approx((1 / 3) / 5)


def test_a_missing_prediction_is_an_error_not_a_wrong_answer() -> None:
    replies = {tid: json.dumps(labels) for tid, labels in GOLD.items()}
    replies.pop(next(iter(GOLD)))
    with pytest.raises(KeyError):
        evaluate.score(replies, GOLD)


def test_the_majority_baseline_is_the_floor_to_beat() -> None:
    s = evaluate.score(evaluate.baseline(SPLITS["train"], SPLITS["test"]), GOLD)
    assert s["invalid"] == 0
    assert s["accuracy"]["category"] == pytest.approx(0.2), "five balanced categories"
    assert s["accuracy"]["priority"] == pytest.approx(0.4), "P3 is the most common priority"
    assert s["exact"] == 0, "the majority category and the majority route never go together"


# --- step 3: the arithmetic ---------------------------------------------------


def test_the_configs_arithmetic_matches_the_model_card() -> None:
    assert config.total_params(config.QWEN25_05B) == 494_032_768, "0.49B on the model card"
    assert config.lora_trainable(config.QWEN25_05B, 16, config.ALL_LINEAR) == 8_798_208
    assert config.optimiser_steps(700, config.TRAIN) == 88, "ceil(700 / 16) = 44 an epoch, two epochs"
    assert config.memory_gb(config.QWEN25_05B, config.TRAIN, 2) == pytest.approx(1.1288, abs=1e-3)
    # NF4 covers the linear layers only; the 136M-parameter embedding stays in bf16.
    assert config.memory_gb(config.QWEN25_05B, config.TRAIN, 4.127 / 8) == pytest.approx(0.5978, abs=1e-3)


# --- steps 3b to 5: the scripts that are not run here -------------------------


@pytest.mark.parametrize("name", ["train.py", "predict.py", "merge.py"])
def test_the_scripts_that_need_a_gpu_compile_and_say_they_were_not_run(name: str) -> None:
    source = (FOLDER / name).read_text(encoding="utf-8")
    compile(source, name, "exec")
    assert "NOT RUN FOR THIS BOOK" in source


def test_the_scripts_use_the_documented_apis() -> None:
    train = (FOLDER / "train.py").read_text(encoding="utf-8")
    assert "SFTTrainer(" in train and "peft_config=peft_config" in train
    assert "completion_only_loss=True" in train
    merge = (FOLDER / "merge.py").read_text(encoding="utf-8")
    assert ".merge_and_unload()" in merge
    predict = (FOLDER / "predict.py").read_text(encoding="utf-8")
    assert "add_generation_prompt=True" in predict and "do_sample=False" in predict


def test_predictions_run_on_the_gpu_when_there_is_one(monkeypatch: pytest.MonkeyPatch) -> None:
    """Stand-ins for torch, transformers and peft: only where the model is put is checked."""
    placed: list[str] = []

    class Model:
        device = "cpu"

        def to(self, device: str) -> Model:
            placed.append(device)
            self.device = device
            return self

        def eval(self) -> Model:
            return self

    model = Model()

    def give_model(*_: object, **__: object) -> Model:
        return model

    fakes = {
        "torch": SimpleNamespace(
            cuda=SimpleNamespace(is_available=lambda: True),
            backends=SimpleNamespace(mps=SimpleNamespace(is_available=lambda: False)),
        ),
        "transformers": SimpleNamespace(
            AutoTokenizer=SimpleNamespace(from_pretrained=give_model),
            AutoModelForCausalLM=SimpleNamespace(from_pretrained=give_model),
        ),
        "peft": SimpleNamespace(PeftModel=SimpleNamespace(from_pretrained=give_model)),
    }
    for name, fake in fakes.items():
        monkeypatch.setitem(sys.modules, name, fake)
    assert load("predict").with_transformers([], "out/adapter") == []
    assert placed == ["cuda"]
    fakes["torch"].cuda.is_available = lambda: False
    load("predict").with_transformers([], None)
    assert placed == ["cuda", "cpu"]


def test_every_training_requirement_is_pinned() -> None:
    lines = [
        line.strip()
        for line in (PROJECT / "requirements.txt").read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.startswith("#")
    ]
    assert {line.split("==")[0] for line in lines} >= {"torch", "transformers", "peft", "trl", "datasets"}
    assert all("==" in line for line in lines), "a training run you cannot repeat is not a result"


@pytest.mark.local
def test_the_stub_template_matches_the_real_qwen_tokenizer() -> None:
    transformers = pytest.importorskip("transformers")
    pytest.importorskip("jinja2")  # apply_chat_template needs it, and transformers does not install it
    real = transformers.AutoTokenizer.from_pretrained(config.MODEL_ID)
    stub = template.StubQwenTokenizer()
    record = data.to_record(SPLITS["train"][0])
    for messages, gen in ((record["prompt"], True), (record["prompt"] + record["completion"], False)):
        assert stub.apply_chat_template(messages, tokenize=False, add_generation_prompt=gen) == real.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=gen
        )
