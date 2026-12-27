"""Lab 27: Dataset Curator and Evaluator.

Solution implementation for conversational dataset curation, schema validation,
deterministic train/val splitting, and knowledge distillation loss evaluation.
"""

from __future__ import annotations

import math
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
    kl: float
    scaled_kl: float
    total_loss: float


class DatasetCurator:
    """Conversational dataset curation and distillation evaluation engine."""

    def to_chatml(self, messages: list[Message]) -> str:
        """Converts an array of message turns into a ChatML string.

        Format: <|im_start|>role\\ncontent<|im_end|>
        """
        valid = [
            m for m in messages
            if m and m.get("content") and str(m["content"]).strip()
        ]
        # Blank turns are dropped, but a kept turn's content is not trimmed:
        # in training data the whitespace is part of the target.
        return "\n".join(
            f"<|im_start|>{m['role']}\n{m['content']}<|im_end|>"
            for m in valid
        )

    def ingest_and_curate(
        self, raw_samples: list[ConversationSample]
    ) -> dict[str, Any]:
        """Checkpoint 1: Ingests raw conversation pairs, strips empty messages and duplicates,

        and converts to ChatML string format.
        """
        cleaned: list[ConversationSample] = []
        chatml_list: list[str] = []
        seen_signatures: set[str] = set()
        removed_count = 0

        for sample in raw_samples:
            raw_msgs = sample.get("messages", [])
            filtered_msgs = [
                m for m in raw_msgs
                if m and m.get("content") and str(m["content"]).strip()
            ]

            if not filtered_msgs:
                removed_count += 1
                continue

            chatml = self.to_chatml(filtered_msgs)

            if chatml in seen_signatures:
                removed_count += 1
                continue

            seen_signatures.add(chatml)
            cleaned_sample: ConversationSample = {
                "messages": filtered_msgs,
            }
            if "id" in sample:
                cleaned_sample["id"] = sample["id"]

            cleaned.append(cleaned_sample)
            chatml_list.append(chatml)

        return {
            "cleaned": cleaned,
            "chatml": chatml_list,
            "removed_count": removed_count,
        }

    def validate_schema(self, sample: ConversationSample) -> bool:
        """Checkpoint 2: Validates schema, enforcing presence of user and assistant turns."""
        messages = sample.get("messages")
        if not messages or len(messages) < 2:
            return False

        has_user = False
        has_assistant = False

        for m in messages:
            if not m or not m.get("content") or not str(m["content"]).strip():
                return False
            role = m.get("role")
            if role == "user":
                has_user = True
            elif role == "assistant":
                has_assistant = True

        return has_user and has_assistant

    def split_train_val(
        self,
        samples: list[ConversationSample],
        train_ratio: float = 0.8,
        seed: int = 42,
    ) -> SplitResult:
        """Checkpoint 2: Performs deterministic train/validation split (80/20 default)."""
        if not samples:
            return {"train": [], "val": []}

        # Deterministic shuffle using 32-bit LCG
        shuffled = list(samples)
        state = seed & 0xFFFFFFFF
        for i in range(len(shuffled) - 1, 0, -1):
            state = (state * 1664525 + 1013904223) & 0xFFFFFFFF
            j = state % (i + 1)
            shuffled[i], shuffled[j] = shuffled[j], shuffled[i]

        train_count = math.floor(len(shuffled) * train_ratio)
        return {
            "train": shuffled[:train_count],
            "val": shuffled[train_count:],
        }

    def _softmax(self, logits: list[float], temperature: float = 1.0) -> list[float]:
        scaled = [x / temperature for x in logits]
        max_val = max(scaled)
        exps = [math.exp(x - max_val) for x in scaled]
        s = sum(exps)
        return [e / s for e in exps]

    def evaluate_distillation_loss(
        self,
        student_logits: list[float],
        teacher_logits: list[float],
        target_label: int,
        temperature: float = 2.0,
        alpha: float = 0.5,
    ) -> DistillationLossResult:
        """Checkpoint 3: Evaluates distillation loss combining Cross-Entropy and KL-divergence

        given teacher and student logits with temperature T and weight alpha.
        Total Loss = (1 - alpha) * L_CE + alpha * T^2 * L_KD
        """
        if len(student_logits) != len(teacher_logits):
            raise ValueError("Student and teacher logits must have equal length")
        if target_label < 0 or target_label >= len(student_logits):
            raise ValueError(f"Target label {target_label} is out of bounds")

        # 1. Hard Cross-Entropy Loss on ground-truth label (T = 1.0)
        student_probs_base = self._softmax(student_logits, 1.0)
        prob_target = max(student_probs_base[target_label], 1e-12)
        ce_loss = -math.log(prob_target)

        # 2. Soft distributions at temperature T
        teacher_probs = self._softmax(teacher_logits, temperature)
        student_probs = self._softmax(student_logits, temperature)

        # 3. KL Divergence: sum p_k * log(p_k / q_k)
        kl = 0.0
        for p_k, q_k in zip(teacher_probs, student_probs):
            p = max(p_k, 1e-12)
            q = max(q_k, 1e-12)
            kl += p * math.log(p / q)

        # 4. Combined weighted loss (alpha weights the teacher's soft-target KL term)
        scaled_kl = (temperature ** 2) * kl
        total_loss = (1.0 - alpha) * ce_loss + alpha * scaled_kl

        return {
            "ce_loss": ce_loss,
            "kl": kl,
            "scaled_kl": scaled_kl,
            "total_loss": total_loss,
        }


def softmax(logits: list[float], temperature: float = 1.0) -> list[float]:
    """Numerically stable softmax with temperature scaling."""
    scaled = [z / temperature for z in logits]
    max_val = max(scaled)
    exps = [math.exp(z - max_val) for z in scaled]
    total = sum(exps)
    return [e / max(total, 1e-12) for e in exps]


class DeterministicTeacher:
    """A deterministic teacher: pinned, reproducible logits at the distillation seam.

    No network, hosted model, paid call or download — the logits are a fixed
    function of the prompt tokens and a seed, acting as a recorded teacher fixture.
    """

    def __init__(self, vocab_size: int, hidden_dim: int, seed: int) -> None:
        self.vocab_size = vocab_size
        self.hidden_dim = hidden_dim
        self.seed = seed

    def logits(self, prompt_tokens: list[int], vocab_size: int | None = None) -> list[float]:
        vs = vocab_size if vocab_size is not None else self.vocab_size
        features = [0.0] * self.hidden_dim
        if prompt_tokens:
            for t in prompt_tokens:
                idx = t % self.hidden_dim
                features[idx] += 1.0 / len(prompt_tokens)
        out: list[float] = []
        for v in range(vs):
            z = 0.0
            for h in range(self.hidden_dim):
                z += math.sin((v + 1) * 3 + (h + 1) * 5 + self.seed) * 0.5 * features[h]
            out.append(z)
        return out


class DistillationRun(TypedDict):
    loss_history: list[float]
    final_loss: float
    converged: bool


def run_distillation_loop(
    samples: list[dict[str, Any]],
    teacher: DeterministicTeacher,
    steps: int = 12,
    learning_rate: float = 0.5,
    temperature: float = 2.0,
    alpha: float = 0.5,
) -> DistillationRun:
    """A genuine gradient-descent distillation loop driven by the real CE+KD loss."""
    vocab_size = teacher.vocab_size
    hidden_dim = teacher.hidden_dim
    curator = DatasetCurator()
    weights = [
        [math.sin((v + 1) * 13 + (h + 1) * 7 + teacher.seed) * 0.1 for h in range(hidden_dim)]
        for v in range(vocab_size)
    ]
    biases = [0.0] * vocab_size

    def forward(features: list[float]) -> list[float]:
        return [
            biases[v] + sum(weights[v][h] * features[h] for h in range(hidden_dim))
            for v in range(vocab_size)
        ]

    loss_history: list[float] = []
    for _ in range(steps):
        total = 0.0
        grad_w = [[0.0] * hidden_dim for _ in range(vocab_size)]
        grad_b = [0.0] * vocab_size
        for sample in samples:
            tokens = sample["input"]
            features = [0.0] * hidden_dim
            if tokens:
                for t in tokens:
                    idx = t % hidden_dim
                    features[idx] += 1.0 / len(tokens)
            student_logits = forward(features)
            teacher_logits = teacher.logits(tokens, vocab_size)
            loss = curator.evaluate_distillation_loss(
                student_logits, teacher_logits, sample["target"], temperature, alpha
            )
            total += loss["total_loss"]

            p_student = softmax(student_logits, 1.0)
            q_student = softmax(student_logits, temperature)
            q_teacher = softmax(teacher_logits, temperature)
            target_idx = sample["target"] % vocab_size
            for v in range(vocab_size):
                y = 1.0 if v == target_idx else 0.0
                dz = (1 - alpha) * (p_student[v] - y) + alpha * temperature * (q_student[v] - q_teacher[v])
                for h in range(hidden_dim):
                    grad_w[v][h] += dz * features[h]
                grad_b[v] += dz

        avg = round(total / len(samples), 6)
        loss_history.append(avg)
        for v in range(vocab_size):
            for h in range(hidden_dim):
                weights[v][h] -= (learning_rate * grad_w[v][h]) / len(samples)
            biases[v] -= (learning_rate * grad_b[v]) / len(samples)

    final_loss = loss_history[-1] if loss_history else 0.0
    return {
        "loss_history": loss_history,
        "final_loss": final_loss,
        "converged": final_loss < loss_history[0] if loss_history else False,
    }


runDistillationLoop = run_distillation_loop
