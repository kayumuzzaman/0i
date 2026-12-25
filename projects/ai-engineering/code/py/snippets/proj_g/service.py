# pyright: reportAttributeAccessIssue=false, reportUnknownMemberType=false, reportUnknownArgumentType=false, reportUnknownVariableType=false
"""Project G's distillation/serving excerpt as a standalone, offline file.

Supporting definitions live outside the synced region; the class inside it is
the code shown in projects/g-distil-and-serve.html.
"""

import math
from collections.abc import Sequence
from typing import Any, TypedDict


class DistillationLossResult(TypedDict):
    loss: float
    task_loss: float
    kl_loss: float
    scaled_kl_loss: float


class ActiveRequest:
    def __init__(self, rid: str, tokens: list[int], max_tokens: int) -> None:
        self.id = rid
        self.prompt_tokens = tokens
        self.generated_tokens: list[int] = []
        self.max_tokens = max_tokens


class BlockManager:
    def __init__(self, total_blocks: int, block_size: int) -> None:
        self.total_blocks = total_blocks
        self.block_size = block_size

    def can_allocate(self, tokens: int) -> bool:
        return tokens >= 0

    def allocate_for_request(self, rid: str, tokens: int) -> None:
        return None

    def append_token(self, rid: str, tokens: int) -> None:
        return None

    def free_request(self, rid: str) -> None:
        return None


def softmax(values: Sequence[float], temperature: float) -> list[float]:
    scaled = [v / temperature for v in values]
    m = max(scaled)
    exps = [math.exp(v - m) for v in scaled]
    total = sum(exps)
    return [value / total for value in exps]


def encode_prompt(prompt: str | Sequence[int], vocab_size: int) -> list[int]:
    if isinstance(prompt, str):
        return [ord(char) % max(vocab_size, 1) for char in prompt]
    return list(prompt)


class ServiceSupport:
    def __init__(self) -> None:
        self.waiting_queue: list[dict[str, Any]] = []
        self.running_queue: list[ActiveRequest] = []
        self.completed_requests: list[ActiveRequest] = []
        self.vocab_size = 100

    def predict_next_token(self, tokens: list[int]) -> int:
        return 0

    def format_completed(self, req: ActiveRequest) -> ActiveRequest:
        return req


# region service
# code/py/snippets/proj_g/service.py
class DistilAndServeService(ServiceSupport):
    def __init__(self, total_blocks: int = 16, block_size: int = 4) -> None:
        super().__init__()
        self.block_manager = BlockManager(total_blocks, block_size)

    def compute_distillation_loss(
        self, student_logits: Sequence[float], teacher_logits: Sequence[float],
        target: int, temperature: float = 2.0, alpha: float = 0.5
    ) -> DistillationLossResult:
        student_probs = softmax(student_logits, 1.0)
        task_loss = -math.log(max(student_probs[target], 1e-12))

        soft_student = softmax(student_logits, temperature)
        soft_teacher = softmax(teacher_logits, temperature)
        kl_loss = sum(qt * math.log(qt / qs) for qt, qs in zip(soft_teacher, soft_student))
        scaled_kl = temperature * temperature * kl_loss
        loss = (1.0 - alpha) * task_loss + alpha * scaled_kl
        return {"loss": loss, "task_loss": task_loss, "kl_loss": kl_loss, "scaled_kl_loss": scaled_kl}

    def step(self) -> bool:
        # 1. Admission: check waiting queue & block capacity
        while self.waiting_queue:
            next_req = self.waiting_queue[0]
            tokens = encode_prompt(next_req["prompt"], self.vocab_size)
            if self.block_manager.can_allocate(len(tokens)):
                self.waiting_queue.pop(0)
                self.block_manager.allocate_for_request(next_req["id"], len(tokens))
                self.running_queue.append(ActiveRequest(next_req["id"], tokens, next_req["max_tokens"]))
            else:
                break  # Await block release from active requests
        # 2. Decode iteration across all admitted requests
        for req in self.running_queue:
            # The full solution preempts a request here when no block is free.
            self.block_manager.append_token(req.id, len(req.prompt_tokens) + len(req.generated_tokens) + 1)
            req.generated_tokens.append(self.predict_next_token(req.prompt_tokens + req.generated_tokens))
            if len(req.generated_tokens) >= req.max_tokens:
                self.block_manager.free_request(req.id)
                self.completed_requests.append(self.format_completed(req))
        # 3. Finished requests leave the batch, so their places are free in the next step
        self.running_queue = [r for r in self.running_queue if len(r.generated_tokens) < r.max_tokens]
        return bool(self.running_queue or self.waiting_queue)
# endregion service
