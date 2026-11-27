"""Lab 27: Dataset Curator and Evaluator.

Starter template for conversational dataset curation, schema validation,
deterministic train/val splitting, and knowledge distillation loss evaluation.
"""

from __future__ import annotations

from typing import Any, TypedDict


class Message(TypedDict):
    role: str
    content: str


class ConversationSample(TypedDict, total=False):
    id: str
    messages: list[Message]


class SplitResult(TypedDict):
    train: list[ConversationSample]
    val: list[ConversationSample]


class DistillationLossResult(TypedDict):
    ce_loss: float
    kd_loss: float
    total_loss: float
    ceLoss: float
    kdLoss: float
    totalLoss: float


class DatasetCurator:
    """Conversational dataset curation and distillation evaluation engine."""

    def to_chatml(self, _messages: list[Message]) -> str:
        """Converts an array of message turns into a ChatML string."""
        return ""

    def ingest_and_curate(
        self, _raw_samples: list[ConversationSample]
    ) -> dict[str, Any]:
        """Checkpoint 1: Ingests raw conversation pairs, strips empty messages and duplicates,

        and converts to ChatML string format.
        """
        return {"cleaned": [], "chatml": [], "removed_count": 0, "removedCount": 0}

    def validate_schema(self, _sample: ConversationSample) -> bool:
        """Checkpoint 2: Validates schema, enforcing presence of user and assistant turns."""
        return False

    def split_train_val(
        self,
        _samples: list[ConversationSample],
        _train_ratio: float = 0.8,
        _seed: int = 42,
    ) -> SplitResult:
        """Checkpoint 2: Performs deterministic train/validation split (80/20 default)."""
        return {"train": [], "val": []}

    def evaluate_distillation_loss(
        self,
        _student_logits: list[float],
        _teacher_logits: list[float],
        _target_label: int,
        _temperature: float = 2.0,
        _alpha: float = 0.5,
    ) -> DistillationLossResult:
        """Checkpoint 3: Evaluates distillation loss combining Cross-Entropy and KL-divergence

        given teacher and student logits with temperature T and weight alpha.
        """
        return {
            "ce_loss": 0.0,
            "kd_loss": 0.0,
            "total_loss": 0.0,
            "ceLoss": 0.0,
            "kdLoss": 0.0,
            "totalLoss": 0.0,
        }


# TODO: implement a deterministic teacher (pinned, reproducible logits at the seam).
class DeterministicTeacher:
    def __init__(self, vocab_size: int, hidden_dim: int, seed: int) -> None:
        self.vocab_size = vocab_size
        self.hidden_dim = hidden_dim
        self.seed = seed

    def logits(self, _prompt_tokens: list[int], vocab_size: int | None = None) -> list[float]:
        return [0.0] * (vocab_size if vocab_size is not None else self.vocab_size)


class DistillationRun(TypedDict):
    loss_history: list[float]
    final_loss: float
    converged: bool


# TODO: implement a real gradient-descent loop driven by the loss above.
def run_distillation_loop(
    _samples: list[dict[str, Any]],
    _teacher: DeterministicTeacher,
    _steps: int = 12,
    _learning_rate: float = 0.5,
    _temperature: float = 2.0,
    _alpha: float = 0.5,
) -> DistillationRun:
    return {"loss_history": [], "final_loss": 0.0, "converged": False}


runDistillationLoop = run_distillation_loop
