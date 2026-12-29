# pyright: basic, reportMissingImports=false
# (torch, transformers, peft, trl and datasets are not in the book's environment)
"""Step 5: merge the adapter into the base model and save it for a local runtime.

NOT RUN FOR THIS BOOK: it needs torch, transformers and peft (pinned in
``../requirements.txt``) and the model download. It follows PEFT 0.22.0's
documented ``merge_and_unload()``, which returns a new model with the adapter
folded into the weights (it is not in place, so keep the return value). The
repository's run-untested.yml check runs it on the adapter of its short CPU smoke
run of train.py, to show that it writes a loadable model folder; that is all it
shows.

Merge into a base in 16 bits, not into a 4-bit one: PEFT's documentation warns
that merging into a quantised base re-quantises the weights, so the merged
model is not exactly the one you evaluated.

    python merge.py out/kestrel-triage-lora out/kestrel-triage-merged

Then, for Ollama, point a Modelfile at the folder (see ``Modelfile``) and run
``ollama create kestrel-triage -f Modelfile``. For llama.cpp, convert the
folder to GGUF with ``convert_hf_to_gguf.py`` and, if you want it smaller,
``llama-quantize`` it (Chapter 28 measures what that costs). Run
``predict.py --ollama`` and ``evaluate.py`` again after either step: a merged
or quantised model is a new model, and it gets a new score.
"""

from __future__ import annotations

import sys

from config import MODEL_ID
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer


def main(adapter_dir: str, out_dir: str) -> None:
    base = AutoModelForCausalLM.from_pretrained(MODEL_ID, dtype="auto")  # bf16, as stored: never a 4-bit base
    merged = PeftModel.from_pretrained(base, adapter_dir).merge_and_unload()
    merged.save_pretrained(out_dir)
    AutoTokenizer.from_pretrained(MODEL_ID).save_pretrained(out_dir)  # the chat template travels with it


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
