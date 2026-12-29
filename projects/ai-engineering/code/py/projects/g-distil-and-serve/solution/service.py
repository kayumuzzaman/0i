"""Project G Solution: Distil and Serve Service.

Implements:
1. Knowledge distillation trainer: Task cross-entropy + scaled teacher-student KL divergence.
2. Inference serving engine: Paged KV-cache block allocation and continuous batch scheduler.
3. Performance benchmarking: Tracks TTFT, TPOT, and throughput (tokens/sec).
"""

from __future__ import annotations

import math
import time
from collections.abc import Sequence
from typing import Any, TypedDict


class DistillationLossResult(TypedDict):
    loss: float
    task_loss: float
    taskLoss: float
    kl_loss: float
    klLoss: float
    scaled_kl_loss: float
    scaledKlLoss: float


class TrainResult(TypedDict):
    initial_loss: float
    initialLoss: float
    final_loss: float
    finalLoss: float
    loss_history: list[float]
    lossHistory: list[float]
    steps: int
    converged: bool


class InferenceResult(TypedDict):
    id: str
    prompt: str | list[int]
    tokens: list[int]
    text: str
    tokens_generated: int
    tokensGenerated: int
    blocks_used: int
    blocksUsed: int
    ttft_ms: float
    ttftMs: float
    tpot_ms: float
    tpotMs: float
    total_latency_ms: float
    totalLatencyMs: float


class BenchmarkResult(TypedDict):
    completed_requests: int
    completedRequests: int
    total_tokens: int
    totalTokens: int
    elapsed_seconds: float
    elapsedSeconds: float
    throughput_tokens_per_sec: float
    throughputTokensPerSec: float
    mean_ttft_ms: float
    meanTtftMs: float
    mean_tpot_ms: float
    meanTpotMs: float
    requests: list[InferenceResult]


class ExecutionHistoryStep(TypedDict):
    step: int
    running_count: int
    runningCount: int
    allocated_blocks: int
    allocatedBlocks: int
    active_ids: list[str]
    activeIds: list[str]


class ActiveRequest:
    def __init__(
        self,
        request_id: str,
        prompt: str | list[int],
        prompt_tokens: list[int],
        max_tokens: int,
        arrival_time: float,
    ) -> None:
        self.id: str = request_id
        self.prompt: str | list[int] = prompt
        self.prompt_tokens: list[int] = prompt_tokens
        self.generated_tokens: list[int] = []
        self.max_tokens: int = max_tokens
        self.arrival_time: float = arrival_time
        self.first_token_time: float | None = None
        self.decode_steps: int = 0


def encode_prompt(prompt: str | Sequence[int], vocab_size: int) -> list[int]:
    if isinstance(prompt, str):
        text = prompt.strip()
        words = [w for w in text.split() if w]
        if not words:
            return [0]
        tokens: list[int] = []
        for i, w in enumerate(words):
            hash_val = 0
            for ch in w:
                hash_val = (hash_val * 31 + ord(ch)) & 0xFFFFFFFF
            tokens.append((hash_val + i) % vocab_size)
        return tokens
    return [int(t) % vocab_size for t in prompt]


def decode_tokens(tokens: Sequence[int]) -> str:
    return " ".join(f"tok_{t}" for t in tokens)


def tokens_to_feature(tokens: Sequence[int], hidden_dim: int) -> list[float]:
    feat = [0.0] * hidden_dim
    if not tokens:
        return feat
    n = len(tokens)
    for t in tokens:
        idx = int(t) % hidden_dim
        feat[idx] += 1.0 / n
    return feat


def softmax(logits: Sequence[float], temperature: float = 1.0) -> list[float]:
    scaled = [z / temperature for z in logits]
    max_val = max(scaled)
    exps = [math.exp(z - max_val) for z in scaled]
    sum_exp = max(sum(exps), 1e-12)
    return [e / sum_exp for e in exps]


def compute_distillation_loss(
    student_logits: Sequence[float],
    teacher_logits: Sequence[float],
    target: int,
    temperature: float = 2.0,
    alpha: float = 0.5,
) -> DistillationLossResult:
    vocab_size = len(student_logits)
    # 1. Task cross-entropy loss (at T = 1.0)
    student_probs = softmax(student_logits, 1.0)
    target_idx = target % vocab_size
    target_prob = max(student_probs[target_idx], 1e-12)
    task_loss = -math.log(target_prob)

    # 2. Soft probabilities at temperature T
    soft_student_probs = softmax(student_logits, temperature)
    soft_teacher_probs = softmax(teacher_logits, temperature)

    # 3. KL divergence: sum(q_t * (ln(q_t) - ln(q_s)))
    kl_loss = 0.0
    for i in range(vocab_size):
        qt = max(soft_teacher_probs[i], 1e-12)
        qs = max(soft_student_probs[i], 1e-12)
        kl_loss += qt * math.log(qt / qs)
    kl_loss = max(0.0, kl_loss)

    # 4. Combined loss with Hinton's T^2 scaling
    scaled_kl_loss = temperature * temperature * kl_loss
    total_loss = (1.0 - alpha) * task_loss + alpha * scaled_kl_loss

    loss_val = round(total_loss, 6)
    task_val = round(task_loss, 6)
    kl_val = round(kl_loss, 6)
    scaled_kl_val = round(scaled_kl_loss, 6)

    return {
        "loss": loss_val,
        "task_loss": task_val,
        "taskLoss": task_val,
        "kl_loss": kl_val,
        "klLoss": kl_val,
        "scaled_kl_loss": scaled_kl_val,
        "scaledKlLoss": scaled_kl_val,
    }


computeDistillationLoss = compute_distillation_loss


class BlockManager:
    def __init__(self, total_blocks: int = 16, block_size: int = 4) -> None:
        self.total_blocks: int = total_blocks
        self.block_size: int = block_size
        self.free_block_ids: list[int] = list(range(total_blocks))
        self.request_allocations: dict[str, list[int]] = {}

    @property
    def totalBlocks(self) -> int:
        return self.total_blocks

    @property
    def blockSize(self) -> int:
        return self.block_size

    @property
    def allocated_blocks_count(self) -> int:
        return self.total_blocks - len(self.free_block_ids)

    @property
    def allocatedBlocksCount(self) -> int:
        return self.allocated_blocks_count

    @property
    def free_blocks_count(self) -> int:
        return len(self.free_block_ids)

    @property
    def freeBlocksCount(self) -> int:
        return self.free_blocks_count

    def can_allocate(self, num_tokens: int) -> bool:
        blocks_needed = math.ceil(max(1, num_tokens) / self.block_size)
        return len(self.free_block_ids) >= blocks_needed

    canAllocate = can_allocate

    def allocate_for_request(self, request_id: str, num_tokens: int) -> list[int]:
        blocks_needed = math.ceil(max(1, num_tokens) / self.block_size)
        if len(self.free_block_ids) < blocks_needed:
            raise RuntimeError(
                f"Insufficient KV blocks: requested {blocks_needed}, free {len(self.free_block_ids)}"
            )
        allocated: list[int] = []
        for _ in range(blocks_needed):
            allocated.append(self.free_block_ids.pop(0))
        self.request_allocations[request_id] = allocated
        return allocated

    allocateForRequest = allocate_for_request

    def append_token(self, request_id: str, current_token_count: int) -> bool:
        current_blocks = self.request_allocations.get(request_id, [])
        capacity = len(current_blocks) * self.block_size
        if current_token_count > capacity:
            if not self.free_block_ids:
                return False
            new_block = self.free_block_ids.pop(0)
            current_blocks.append(new_block)
            self.request_allocations[request_id] = current_blocks
        return True

    appendToken = append_token

    def free_request(self, request_id: str) -> list[int]:
        blocks = self.request_allocations.pop(request_id, [])
        self.free_block_ids.extend(blocks)
        return blocks

    freeRequest = free_request

    def get_request_blocks(self, request_id: str) -> list[int]:
        return self.request_allocations.get(request_id, [])

    getRequestBlocks = get_request_blocks


class DistilAndServeService:
    def __init__(
        self,
        total_blocks: int = 16,
        block_size: int = 4,
        vocab_size: int = 16,
        hidden_dim: int = 8,
        totalBlocks: int | None = None,
        blockSize: int | None = None,
        vocabSize: int | None = None,
        hiddenDim: int | None = None,
    ) -> None:
        tb = totalBlocks if totalBlocks is not None else total_blocks
        bs = blockSize if blockSize is not None else block_size
        vs = vocabSize if vocabSize is not None else vocab_size
        hd = hiddenDim if hiddenDim is not None else hidden_dim

        self.vocab_size: int = vs
        self.hidden_dim: int = hd
        self.block_manager: BlockManager = BlockManager(tb, bs)

        # Deterministic student model weights
        self.student_weights: list[list[float]] = [
            [math.sin(v * 13 + h * 7) * 0.1 for h in range(hd)]
            for v in range(vs)
        ]
        self.student_biases: list[float] = [0.0] * vs

        self.waiting_queue: list[dict[str, Any]] = []
        self.running_queue: list[ActiveRequest] = []
        self.completed_requests: list[InferenceResult] = []
        self.execution_history: list[ExecutionHistoryStep] = []
        self.step_count: int = 0

    @property
    def blockManager(self) -> BlockManager:
        return self.block_manager

    @property
    def completedRequests(self) -> list[InferenceResult]:
        return self.completed_requests

    @property
    def executionHistory(self) -> list[ExecutionHistoryStep]:
        return self.execution_history

    def compute_distillation_loss(
        self,
        student_logits: Sequence[float],
        teacher_logits: Sequence[float],
        target: int,
        temperature: float = 2.0,
        alpha: float = 0.5,
    ) -> DistillationLossResult:
        return compute_distillation_loss(
            student_logits, teacher_logits, target, temperature, alpha
        )

    computeDistillationLoss = compute_distillation_loss

    def _forward_student(self, features: Sequence[float]) -> list[float]:
        logits: list[float] = [0.0] * self.vocab_size
        for v in range(self.vocab_size):
            val = self.student_biases[v]
            row = self.student_weights[v]
            for h in range(self.hidden_dim):
                val += row[h] * features[h]
            logits[v] = val
        return logits

    def train_student(
        self,
        training_data: Sequence[dict[str, Any]],
        steps: int = 30,
        learning_rate: float = 0.5,
        temperature: float = 2.0,
        alpha: float = 0.5,
        learningRate: float | None = None,
    ) -> TrainResult:
        lr = learningRate if learningRate is not None else learning_rate
        if not training_data:
            return {
                "initial_loss": 0.0,
                "initialLoss": 0.0,
                "final_loss": 0.0,
                "finalLoss": 0.0,
                "loss_history": [],
                "lossHistory": [],
                "steps": 0,
                "converged": False,
            }

        loss_history: list[float] = []
        num_samples = len(training_data)

        for _ in range(steps):
            step_total_loss = 0.0
            grad_w: list[list[float]] = [
                [0.0] * self.hidden_dim for _ in range(self.vocab_size)
            ]
            grad_b: list[float] = [0.0] * self.vocab_size

            for sample in training_data:
                raw_input = sample.get("input", [])
                tokens = (
                    encode_prompt(raw_input, self.vocab_size)
                    if isinstance(raw_input, str)
                    else list(raw_input)
                )
                x = tokens_to_feature(tokens, self.hidden_dim)
                z_student = self._forward_student(x)
                z_teacher = sample.get("teacher_logits") or sample.get("teacherLogits", [])
                target = int(sample.get("target", 0))

                loss_res = compute_distillation_loss(
                    z_student, z_teacher, target, temperature, alpha
                )
                step_total_loss += loss_res["loss"]

                p_student = softmax(z_student, 1.0)
                q_student = softmax(z_student, temperature)
                q_teacher = softmax(z_teacher, temperature)
                target_idx = target % self.vocab_size

                for v in range(self.vocab_size):
                    y = 1.0 if v == target_idx else 0.0
                    ce_grad = p_student[v] - y
                    kl_grad = temperature * (q_student[v] - q_teacher[v])
                    dz = (1.0 - alpha) * ce_grad + alpha * kl_grad

                    row_grad = grad_w[v]
                    for h in range(self.hidden_dim):
                        row_grad[h] += dz * x[h]
                    grad_b[v] += dz

            avg_loss = round(step_total_loss / num_samples, 6)
            loss_history.append(avg_loss)

            for v in range(self.vocab_size):
                row = self.student_weights[v]
                row_g = grad_w[v]
                for h in range(self.hidden_dim):
                    row[h] -= (lr * row_g[h]) / num_samples
                self.student_biases[v] -= (lr * grad_b[v]) / num_samples

        initial_loss = loss_history[0] if loss_history else 0.0
        final_loss = loss_history[-1] if loss_history else 0.0
        converged = final_loss < initial_loss * 0.7

        return {
            "initial_loss": initial_loss,
            "initialLoss": initial_loss,
            "final_loss": final_loss,
            "finalLoss": final_loss,
            "loss_history": loss_history,
            "lossHistory": loss_history,
            "steps": steps,
            "converged": converged,
        }

    trainStudent = train_student

    def _predict_next_token(self, sequence: Sequence[int]) -> int:
        feat = tokens_to_feature(sequence, self.hidden_dim)
        logits = self._forward_student(feat)
        best_token = 0
        max_val = -float("inf")
        for v in range(self.vocab_size):
            if logits[v] > max_val:
                max_val = logits[v]
                best_token = v
        return best_token

    def add_request(self, request: dict[str, Any]) -> None:
        req_copy = dict(request)
        if "arrivalTime" in req_copy and "arrival_time" not in req_copy:
            req_copy["arrival_time"] = req_copy["arrivalTime"]
        if "maxTokens" in req_copy and "max_tokens" not in req_copy:
            req_copy["max_tokens"] = req_copy["maxTokens"]
        if "arrival_time" not in req_copy:
            req_copy["arrival_time"] = time.perf_counter() * 1000.0
        prompt_tokens = encode_prompt(req_copy["prompt"], self.vocab_size)
        total_tokens = len(prompt_tokens) + req_copy["max_tokens"]
        pool = self.block_manager.total_blocks
        # A request larger than the whole pool would wait for ever.
        if total_tokens > pool * self.block_manager.block_size:
            raise ValueError(f"{req_copy['id']} needs {total_tokens} tokens of the {pool} blocks")
        self.waiting_queue.append(req_copy)

    addRequest = add_request

    def step(self) -> bool:
        now_ms = time.perf_counter() * 1000.0

        # 1. Admission: schedule waiting requests into free blocks
        while self.waiting_queue:
            next_req = self.waiting_queue[0]
            prompt = next_req.get("prompt", "")
            raw_tokens = (
                encode_prompt(prompt, self.vocab_size)
                if isinstance(prompt, str)
                else list(prompt)
            )
            if self.block_manager.can_allocate(len(raw_tokens)):
                self.waiting_queue.pop(0)
                req_id = str(next_req.get("id", f"req_{self.step_count}"))
                self.block_manager.allocate_for_request(req_id, len(raw_tokens))
                active = ActiveRequest(
                    request_id=req_id,
                    prompt=prompt,
                    prompt_tokens=raw_tokens,
                    max_tokens=int(next_req.get("max_tokens", 8)),
                    arrival_time=float(next_req.get("arrival_time", now_ms)),
                )
                self.running_queue.append(active)
            else:
                break

        if not self.running_queue:
            return len(self.waiting_queue) > 0

        # Record execution state for concurrency inspection
        active_ids = [r.id for r in self.running_queue]
        step_dict: ExecutionHistoryStep = {
            "step": self.step_count,
            "running_count": len(self.running_queue),
            "runningCount": len(self.running_queue),
            "allocated_blocks": self.block_manager.allocated_blocks_count,
            "allocatedBlocks": self.block_manager.allocated_blocks_count,
            "active_ids": active_ids,
            "activeIds": active_ids,
        }
        self.execution_history.append(step_dict)

        still_running: list[ActiveRequest] = []

        # 2. Decode iteration across all admitted requests, the oldest first
        pending = list(self.running_queue)
        while pending:
            req = pending.pop(0)
            total_tokens = len(req.prompt_tokens) + len(req.generated_tokens) + 1
            block_ok = self.block_manager.append_token(req.id, total_tokens)
            while not block_ok:
                # Evict the youngest request, so the oldest always moves on. When this one
                # is the youngest, it goes back to the queue itself.
                victim = pending.pop() if pending else req
                self.block_manager.free_request(victim.id)
                self.waiting_queue.insert(
                    0,
                    {
                        "id": victim.id,
                        "prompt": victim.prompt,
                        "max_tokens": victim.max_tokens,
                        "arrival_time": victim.arrival_time,
                    },
                )
                if victim is req:
                    break
                block_ok = self.block_manager.append_token(req.id, total_tokens)
            if not block_ok:
                continue

            seq = req.prompt_tokens + req.generated_tokens
            next_token = self._predict_next_token(seq)
            req.generated_tokens.append(next_token)
            # Read the clock after the first token exists: TTFT is the wait plus its computation.
            if req.first_token_time is None:
                req.first_token_time = time.perf_counter() * 1000.0
            req.decode_steps += 1

            if len(req.generated_tokens) >= req.max_tokens:
                blocks_used = len(self.block_manager.get_request_blocks(req.id))
                self.block_manager.free_request(req.id)

                completion_time = time.perf_counter() * 1000.0
                ttft_ms = max(0.1, req.first_token_time - req.arrival_time)
                total_latency_ms = max(ttft_ms, completion_time - req.arrival_time)
                decode_time_ms = max(0.01, total_latency_ms - ttft_ms)
                tpot_ms = (
                    decode_time_ms / (len(req.generated_tokens) - 1)
                    if len(req.generated_tokens) > 1
                    else decode_time_ms
                )

                gen_count = len(req.generated_tokens)
                res: InferenceResult = {
                    "id": req.id,
                    "prompt": req.prompt,
                    "tokens": req.generated_tokens,
                    "text": decode_tokens(req.generated_tokens),
                    "tokens_generated": gen_count,
                    "tokensGenerated": gen_count,
                    "blocks_used": blocks_used,
                    "blocksUsed": blocks_used,
                    "ttft_ms": round(ttft_ms, 3),
                    "ttftMs": round(ttft_ms, 3),
                    "tpot_ms": round(tpot_ms, 3),
                    "tpotMs": round(tpot_ms, 3),
                    "total_latency_ms": round(total_latency_ms, 3),
                    "totalLatencyMs": round(total_latency_ms, 3),
                }
                self.completed_requests.append(res)
            else:
                still_running.append(req)

        self.running_queue = still_running
        self.step_count += 1
        return len(self.running_queue) > 0 or len(self.waiting_queue) > 0

    def process_all(self) -> list[InferenceResult]:
        # The oldest request moves on in every step, so the loop ends.
        while self.step():
            pass
        return self.completed_requests

    processAll = process_all

    def serve_request(
        self,
        prompt: str | list[int],
        max_tokens: int = 8,
        maxTokens: int | None = None,
    ) -> InferenceResult:
        mt = maxTokens if maxTokens is not None else max_tokens
        req_id = f"req_{int(time.time() * 1000)}"
        self.add_request({"id": req_id, "prompt": prompt, "max_tokens": mt})
        self.process_all()
        for r in self.completed_requests:
            if r["id"] == req_id:
                return r
        raise RuntimeError(f"Failed to serve request {req_id}")

    serveRequest = serve_request

    def benchmark(
        self, requests: Sequence[dict[str, Any]]
    ) -> BenchmarkResult:
        start_time = time.perf_counter()
        for req in requests:
            self.add_request(req)
        self.process_all()
        elapsed_seconds = max(0.001, time.perf_counter() - start_time)

        total_tokens = sum(r["tokens_generated"] for r in self.completed_requests)
        throughput = round(total_tokens / elapsed_seconds, 2)
        mean_ttft = round(
            sum(r["ttft_ms"] for r in self.completed_requests)
            / max(1, len(self.completed_requests)),
            3,
        )
        mean_tpot = round(
            sum(r["tpot_ms"] for r in self.completed_requests)
            / max(1, len(self.completed_requests)),
            3,
        )

        n_completed = len(self.completed_requests)
        return {
            "completed_requests": n_completed,
            "completedRequests": n_completed,
            "total_tokens": total_tokens,
            "totalTokens": total_tokens,
            "elapsed_seconds": round(elapsed_seconds, 4),
            "elapsedSeconds": round(elapsed_seconds, 4),
            "throughput_tokens_per_sec": throughput,
            "throughputTokensPerSec": throughput,
            "mean_ttft_ms": mean_ttft,
            "meanTtftMs": mean_ttft,
            "mean_tpot_ms": mean_tpot,
            "meanTpotMs": mean_tpot,
            "requests": list(self.completed_requests),
        }

    def artifact_hash(self) -> str:
        """Deterministic fingerprint of the pinned student artifact."""
        return artifact_hash(self.student_weights, self.student_biases)


class RecordedTeacherProvider:
    """A recorded provider seam: pinned teacher responses, no network fallback."""

    def __init__(self, revision: str, responses: Sequence[dict[str, Any]]) -> None:
        self.revision = revision
        self._responses: dict[str, list[float]] = {
            ",".join(str(t) for t in r["request"]): list(r["logits"])
            for r in responses
        }

    def complete(self, prompt_tokens: Sequence[int]) -> list[float]:
        key = ",".join(str(t) for t in prompt_tokens)
        if key not in self._responses:
            raise RuntimeError(
                f"No recorded teacher response for [{key}] at revision {self.revision}"
            )
        return list(self._responses[key])


class RunRecord(TypedDict):
    run_id: str
    runId: str
    config: dict[str, Any]
    initial_loss: float
    initialLoss: float
    final_loss: float
    finalLoss: float
    artifact_hash: str
    artifactHash: str
    recorded_at: int
    recordedAt: int


class ExperimentTracker:
    """An in-memory, MLflow-shaped tracker for recorded training runs."""

    def __init__(self) -> None:
        self._runs: list[RunRecord] = []

    def log_run(
        self, config: dict[str, Any], result: TrainResult, artifact_hash_value: str
    ) -> RunRecord:
        run_id = f"run_{len(self._runs) + 1}"
        record: RunRecord = {
            "run_id": run_id,
            "runId": run_id,
            "config": dict(config),
            "initial_loss": result["initial_loss"],
            "initialLoss": result["initial_loss"],
            "final_loss": result["final_loss"],
            "finalLoss": result["final_loss"],
            "artifact_hash": artifact_hash_value,
            "artifactHash": artifact_hash_value,
            "recorded_at": 0,
            "recordedAt": 0,
        }
        self._runs.append(record)
        return record

    logRun = log_run

    def get_runs(self) -> list[RunRecord]:
        return list(self._runs)

    getRuns = get_runs

    def get_run(self, run_id: str) -> RunRecord | None:
        return next((r for r in self._runs if r["run_id"] == run_id), None)

    getRun = get_run


def artifact_hash(weights: Sequence[Sequence[float]], biases: Sequence[float]) -> str:
    """Deterministic FNV-1a fingerprint of the pinned student artifact."""
    value = 0xCBF29CE484222325
    prime = 0x100000001B3
    mask = 0xFFFFFFFFFFFFFFFF

    def add(n: float) -> None:
        nonlocal value
        value ^= (round(n * 10000) & 0xFFFFFFFF)
        value = (value * prime) & mask

    for row in weights:
        for w in row:
            add(w)
    for b in biases:
        add(b)
    return f"{value:016x}"


class TrainedRun(TypedDict):
    train: TrainResult
    run: RunRecord


def train_with_tracking(
    service: DistilAndServeService,
    inputs: Sequence[Sequence[int]],
    targets: Sequence[int],
    provider: RecordedTeacherProvider,
    tracker: ExperimentTracker,
    steps: int = 30,
    learning_rate: float = 0.5,
    temperature: float = 2.0,
    alpha: float = 0.5,
) -> TrainedRun:
    """Wire the recorded seam into the real training loop and track the run."""
    training_data = [
        {
            "input": list(inp),
            "target": targets[i] if i < len(targets) else 0,
            "teacher_logits": provider.complete(inp),
        }
        for i, inp in enumerate(inputs)
    ]
    train = service.train_student(training_data, steps, learning_rate, temperature, alpha)
    run = tracker.log_run(
        {
            "teacherRevision": provider.revision,
            "steps": steps,
            "learningRate": learning_rate,
            "temperature": temperature,
            "alpha": alpha,
            "samples": len(inputs),
        },
        train,
        service.artifact_hash(),
    )
    return {"train": train, "run": run}


trainWithTracking = train_with_tracking
