# pyright: basic, reportMissingImports=false
# (torch, transformers, peft, trl and datasets are not in the book's environment)
"""Step 3b: train a LoRA adapter with TRL and PEFT.

NOT RUN FOR THIS BOOK. This script needs torch, transformers, peft, trl and
datasets (pinned in ``../requirements.txt``), the model download, and a GPU,
or a CPU run whose length we did not measure. The book's own machine has none
of these, so no loss curve, timing or score from this script appears in the
book. It is written against the documented APIs of the pinned versions (TRL
1.20.0's SFTTrainer and SFTConfig, PEFT 0.22.0's LoraConfig), checked on
27 December 2026. The repository's run-untested.yml check does run it, on a
GitHub CPU runner with the pinned versions (torch from the CPU index), but only
as a smoke run: 32 training records, 4 optimiser steps, to show that it starts,
trains and saves an adapter. The full 88-step run was not done, and no number
from the smoke run is shown.

What it does:

- reads the prompt-completion records ``data.py`` wrote;
- lets SFTTrainer load the model by name and apply the model's own chat
  template, and compute the loss on the completion only (the default for a
  prompt-completion dataset);
- wraps the model in a LoRA adapter from ``config.TRAIN``;
- evaluates the validation loss after each epoch, saves the adapter.

Run it from this folder, in an environment with the pinned requirements:

    python data.py data
    python train.py data
"""

from __future__ import annotations

import sys

import torch
from config import TRAIN
from datasets import load_dataset
from peft import LoraConfig
from trl import SFTConfig, SFTTrainer


def main(data_dir: str) -> None:
    dataset = load_dataset(
        "json",
        data_files={"train": f"{data_dir}/train.jsonl", "validation": f"{data_dir}/validation.jsonl"},
    )
    peft_config = LoraConfig(
        r=TRAIN.r,
        lora_alpha=TRAIN.lora_alpha,
        lora_dropout=TRAIN.lora_dropout,
        target_modules=list(TRAIN.target_modules),
        task_type="CAUSAL_LM",
    )
    args = SFTConfig(
        output_dir=TRAIN.output_dir,
        num_train_epochs=TRAIN.epochs,
        per_device_train_batch_size=TRAIN.batch_size,
        gradient_accumulation_steps=TRAIN.grad_accum,
        learning_rate=TRAIN.learning_rate,
        max_length=TRAIN.max_length,
        completion_only_loss=True,  # the default for prompt-completion data; said out loud
        eval_strategy="epoch",
        save_strategy="epoch",
        logging_steps=10,
        seed=TRAIN.seed,
        report_to="none",
        # TRL turns bf16 on by default, and transformers refuses bf16 without a GPU that has it:
        # on a CPU (or an older GPU) train in fp32 instead.
        bf16=torch.cuda.is_available() and torch.cuda.is_bf16_supported(),
    )
    trainer = SFTTrainer(
        model=TRAIN.model_id,
        args=args,
        train_dataset=dataset["train"],
        eval_dataset=dataset["validation"],
        peft_config=peft_config,
    )
    trainer.train()
    trainer.save_model(TRAIN.output_dir)  # writes the adapter, not the whole model


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data")
