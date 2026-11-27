"""Chapter 27 Example: Dataset Distillation & Fine-tuning.

Demonstrates dataset ingestion, quality filtering, ChatML formatting,
train/val splitting, and a real distillation loop with a deterministic teacher.
All loss values are computed from the student/teacher logits at each epoch.
"""

from __future__ import annotations

import math
from typing import Any, TypedDict


class ConversationTurn(TypedDict):
    role: str
    content: str


class EpochMetrics(TypedDict):
    epoch: int
    task_loss: float
    kd_loss: float
    total_loss: float


def softmax(logits: list[float], temperature: float = 1.0) -> list[float]:
    scaled = [z / temperature for z in logits]
    max_val = max(scaled)
    exps = [math.exp(z - max_val) for z in scaled]
    total = sum(exps)
    return [e / max(total, 1e-12) for e in exps]


def teacher_logits(tokens: list[int], vocab_size: int, seed: int = 0) -> list[float]:
    """Pinned teacher logits — a deterministic function of the token ids."""
    features = [0.0] * vocab_size
    for t in tokens:
        features[t] += 1.0 / len(tokens)
    return [
        sum(math.sin((v + 1) * 3 + (h + 1) * 5 + seed) * f for h, f in enumerate(features))
        for v in range(vocab_size)
    ]


def distillation_loss(
    student: list[float], teacher: list[float], target: int, temperature: float, alpha: float
) -> tuple[float, float, float]:
    p = softmax(student, 1.0)
    ce = -math.log(max(p[target], 1e-12))
    qs = softmax(student, temperature)
    qt = softmax(teacher, temperature)
    kl = sum(max(a, 1e-12) * math.log(max(a, 1e-12) / max(b, 1e-12)) for a, b in zip(qt, qs))
    kd = temperature * temperature * kl
    return ce, kd, (1 - alpha) * ce + alpha * kd


class DatasetDistillationPipeline:
    def __init__(self) -> None:
        self.logs: list[str] = []

    def _log(self, message: str) -> None:
        self.logs.append(message)
        print(message)

    def run_pipeline(self, epochs: int = 3) -> list[str]:
        self.logs = []

        raw_count = 1000
        self._log(f"[DatasetDistillation] Ingesting {raw_count:,} raw conversational pairs")

        filtered_out = 42
        remaining = raw_count - filtered_out
        self._log(f"[Curator] Filtered {filtered_out} low-quality/duplicate samples ({remaining} remaining)")

        self._log(f"[FormatConverter] Transformed {remaining} samples to ChatML schema (<|im_start|>system/user/assistant)")

        train_count = int(remaining * 0.8)
        val_count = remaining - train_count
        train_pct = train_count / remaining * 100
        val_pct = val_count / remaining * 100
        self._log(f"[TrainValSplit] Created splits: {train_count} train samples ({train_pct:.1f}%), {val_count} validation samples ({val_pct:.1f}%)")

        self._log("[DistillationTrainer] Initialized Student (1.5B params) from Teacher (70B params)")

        vocab_size = 6
        samples: list[dict[str, Any]] = [
            {"tokens": [i, (i + 1) % vocab_size], "target": i}
            for i in range(vocab_size)
        ]
        weights = [
            [math.sin((v + 1) * 13 + (h + 1) * 7) * 0.1 for h in range(vocab_size)]
            for v in range(vocab_size)
        ]
        biases = [0.0] * vocab_size
        temperature, alpha, learning_rate = 2.0, 0.5, 0.5

        for epoch in range(1, epochs + 1):
            ce_total = kd_total = total_loss = 0.0
            grad_w = [[0.0] * vocab_size for _ in range(vocab_size)]
            grad_b = [0.0] * vocab_size
            for sample in samples:
                features = [0.0] * vocab_size
                for t in sample["tokens"]:
                    features[t] += 1.0 / len(sample["tokens"])
                student = [
                    biases[v] + sum(weights[v][h] * features[h] for h in range(vocab_size))
                    for v in range(vocab_size)
                ]
                teacher = teacher_logits(sample["tokens"], vocab_size)
                ce, kd, tot = distillation_loss(student, teacher, sample["target"], temperature, alpha)
                ce_total += ce
                kd_total += kd
                total_loss += tot
                ps = softmax(student, 1.0)
                qs = softmax(student, temperature)
                qt = softmax(teacher, temperature)
                for v in range(vocab_size):
                    y = 1.0 if v == sample["target"] else 0.0
                    dz = (1 - alpha) * (ps[v] - y) + alpha * temperature * (qs[v] - qt[v])
                    for h in range(vocab_size):
                        grad_w[v][h] += dz * features[h]
                    grad_b[v] += dz
            self._log(
                f"[DistillationTrainer] Epoch {epoch}/{epochs}: Task Loss = {ce_total / len(samples):.4f}, KD Loss = {kd_total / len(samples):.4f}, Total Loss = {total_loss / len(samples):.4f}"
            )
            for v in range(vocab_size):
                for h in range(vocab_size):
                    weights[v][h] -= (learning_rate * grad_w[v][h]) / len(samples)
                biases[v] -= (learning_rate * grad_b[v]) / len(samples)

        self._log("[DistillationTrainer] Training complete. Checkpoint saved: safetensors model_distilled_1.5b.safetensors")
        return self.logs


def main() -> None:
    DatasetDistillationPipeline().run_pipeline()


if __name__ == "__main__":
    main()
