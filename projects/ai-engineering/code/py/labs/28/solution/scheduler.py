"""Lab 28: Batched Inference Scheduler Solution (Python)."""

from __future__ import annotations

import math
from typing import Any, Literal, cast

RequestPhase = Literal["WAITING", "PREFILL", "DECODE", "COMPLETED"]


class ActiveRequest:
    def __init__(
        self,
        req_id: str,
        prompt_tokens: int,
        max_new_tokens: int,
        arrival_timestamp: int,
    ) -> None:
        self.id = req_id
        self.prompt_tokens = prompt_tokens
        self.max_new_tokens = max_new_tokens
        self.arrival_timestamp = arrival_timestamp
        self.phase: RequestPhase = "WAITING"
        self.tokens_generated = 0
        self.first_token_timestamp: int | None = None
        self.completion_timestamp: int | None = None
        self.allocated_blocks: list[int] = []


class BatchedInferenceScheduler:
    def __init__(
        self,
        block_size: int = 16,
        total_blocks: int = 64,
        max_batch_tokens: int = 128,
    ) -> None:
        self.block_size = block_size
        self.total_blocks = total_blocks
        self.max_batch_tokens = max_batch_tokens

        self.free_blocks: list[int] = list(range(total_blocks))
        self.queue: list[ActiveRequest] = []
        self.completed: list[ActiveRequest] = []
        self.total_tokens_processed = 0
        self.first_step_time = 0
        self.last_step_time = 0

    def add_request(self, request: dict[str, Any]) -> None:
        req_id = request.get("id") or request.get("req_id", "")
        prompt_tokens = request.get("promptTokens") or request.get("prompt_tokens", 0)
        max_new_tokens = request.get("maxNewTokens") or request.get("max_new_tokens", 0)
        arrival_timestamp = request.get("arrivalTimestamp") or request.get("arrival_timestamp", 0)

        self.queue.append(
            ActiveRequest(
                req_id=req_id,
                prompt_tokens=prompt_tokens,
                max_new_tokens=max_new_tokens,
                arrival_timestamp=arrival_timestamp,
            )
        )

    addRequest = add_request

    def get_free_block_count(self) -> int:
        return len(self.free_blocks)

    getFreeBlockCount = get_free_block_count

    def get_block_table(self, request_id: str) -> list[int]:
        for req in self.queue:
            if req.id == request_id:
                return list(req.allocated_blocks)
        for req in self.completed:
            if req.id == request_id:
                return list(req.allocated_blocks)
        return []

    getBlockTable = get_block_table

    def get_request_phase(self, request_id: str) -> RequestPhase | None:
        for req in self.queue:
            if req.id == request_id:
                return req.phase
        for req in self.completed:
            if req.id == request_id:
                return req.phase
        return None

    getRequestPhase = get_request_phase

    def _complete_if_done(self, req: ActiveRequest, current_time: int) -> bool:
        if req.tokens_generated < req.max_new_tokens:
            return False
        req.phase = "COMPLETED"
        req.completion_timestamp = current_time

        # Free physical blocks
        self.free_blocks.extend(req.allocated_blocks)
        req.allocated_blocks = []
        return True

    def step(self, current_time: int) -> dict[str, list[str]]:
        if self.first_step_time == 0:
            self.first_step_time = current_time
        self.last_step_time = current_time

        token_budget = self.max_batch_tokens
        scheduled_decodes: list[str] = []
        scheduled_prefills: list[str] = []
        completed_this_step: list[str] = []

        # 1. Prioritize decode requests
        decode_requests = [r for r in self.queue if r.phase == "DECODE"]
        for req in decode_requests:
            if token_budget < 1:
                break

            # The step reads the newest token, so the cache holds the prompt and every
            # token generated so far.
            cached_tokens = req.prompt_tokens + req.tokens_generated
            needed_blocks = math.ceil(cached_tokens / self.block_size)
            if needed_blocks > len(req.allocated_blocks):
                if not self.free_blocks:
                    continue
                req.allocated_blocks.append(self.free_blocks.pop(0))

            req.tokens_generated += 1
            token_budget -= 1
            self.total_tokens_processed += 1
            scheduled_decodes.append(req.id)

            if self._complete_if_done(req, current_time):
                completed_this_step.append(req.id)

        # 2. Schedule prefill requests
        waiting_requests = [r for r in self.queue if r.phase == "WAITING"]
        for req in waiting_requests:
            prompt_len = req.prompt_tokens
            blocks_needed = math.ceil(prompt_len / self.block_size)

            if prompt_len <= token_budget and blocks_needed <= len(self.free_blocks):
                token_budget -= prompt_len
                self.total_tokens_processed += prompt_len

                for _ in range(blocks_needed):
                    req.allocated_blocks.append(self.free_blocks.pop(0))

                # The prefill gives the first of the new tokens.
                req.phase = "DECODE"
                req.tokens_generated = 1
                req.first_token_timestamp = current_time
                scheduled_prefills.append(req.id)
                if self._complete_if_done(req, current_time):
                    completed_this_step.append(req.id)

        # Move completed to completed list
        self.completed.extend([r for r in self.queue if r.phase == "COMPLETED"])
        self.queue = [r for r in self.queue if r.phase != "COMPLETED"]

        res = {
            "scheduledPrefills": scheduled_prefills,
            "scheduledDecodes": scheduled_decodes,
            "completed": completed_this_step,
            "scheduled_prefills": scheduled_prefills,
            "scheduled_decodes": scheduled_decodes,
        }
        return res

    def get_completed_requests(self) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        for r in self.completed:
            first_time = r.first_token_timestamp or r.arrival_timestamp
            ttft = first_time - r.arrival_timestamp
            # The first token comes out of the prefill and each decode step gives one more,
            # so N tokens have N - 1 gaps between them.
            gaps = r.tokens_generated - 1
            tpot = 0.0
            if gaps > 0 and r.completion_timestamp and r.first_token_timestamp:
                tpot = (r.completion_timestamp - r.first_token_timestamp) / gaps

            results.append({"id": r.id, "ttft": ttft, "tpot": tpot})
        return results

    getCompletedRequests = get_completed_requests

    def get_engine_metrics(self) -> dict[str, Any]:
        finished = self.get_completed_requests()
        if not finished:
            return {
                "meanTtft": 0.0,
                "meanTpot": 0.0,
                "throughput": 0.0,
                "activeRequests": len(self.queue),
                "freeBlocks": len(self.free_blocks),
            }

        mean_ttft = sum(r["ttft"] for r in finished) / len(finished)
        # A request with one token has no gap, so it has no TPOT to count.
        tpots = [r["tpot"] for r in finished if r["tpot"] > 0]
        mean_tpot = sum(tpots) / len(tpots) if tpots else 0.0
        elapsed_sec = max((self.last_step_time - self.first_step_time) / 1000.0, 0.001)
        throughput = self.total_tokens_processed / elapsed_sec

        return {
            "meanTtft": mean_ttft,
            "meanTpot": mean_tpot,
            "throughput": throughput,
            "activeRequests": len(self.queue),
            "freeBlocks": len(self.free_blocks),
            "mean_ttft": mean_ttft,
            "mean_tpot": mean_tpot,
        }

    getEngineMetrics = get_engine_metrics


class LocalInferenceServer:
    """A real local inference-server seam: loopback HTTP + in-process dispatcher.

    Requests are served through the real batching scheduler using a virtual step
    clock. TTFT/TPOT/throughput are computed by the scheduler; no canned strings,
    hosted model or GPU is involved.
    """

    def __init__(
        self, block_size: int = 16, total_blocks: int = 64, max_batch_tokens: int = 128
    ) -> None:
        self.scheduler = BatchedInferenceScheduler(block_size, total_blocks, max_batch_tokens)
        self._httpd: Any = None
        self._thread: Any = None
        self._bound_port = 0

    def handle(self, method: str, path: str, body: Any = None) -> dict[str, Any]:
        if method == "GET" and path == "/health":
            return {"status": 200, "body": {"status": "ok"}}
        if method == "POST" and path == "/generate":
            body_dict = cast(dict[str, Any], body) if isinstance(body, dict) else {}
            requests: Any = body_dict.get("requests")
            if not isinstance(requests, list):
                return {"status": 400, "body": {"error": "requests must be an array"}}
            for r in cast(list[dict[str, Any]], requests):
                self.scheduler.add_request(r)
            t = 100
            for _ in range(1000):
                res = self.scheduler.step(t)
                if not res["scheduled_prefills"] and not res["scheduled_decodes"] and not res["completed"]:
                    break
                t += 10
            return {
                "status": 200,
                "body": {
                    "completed": self.scheduler.get_completed_requests(),
                    "metrics": self.scheduler.get_engine_metrics(),
                },
            }
        return {"status": 404, "body": {"error": "not found"}}

    def listen(self) -> int:
        import json
        import threading
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

        server = self

        class Handler(BaseHTTPRequestHandler):
            def _reply(self, status: int, payload: Any) -> None:
                data = json.dumps(payload).encode("utf-8")
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self) -> None:
                out = server.handle("GET", self.path.split("?")[0])
                self._reply(out["status"], out["body"])

            def do_POST(self) -> None:
                length = int(self.headers.get("content-length", 0))
                raw = self.rfile.read(length) if length else b""
                try:
                    body = json.loads(raw) if raw else None
                except json.JSONDecodeError:
                    self._reply(400, {"error": "invalid JSON"})
                    return
                out = server.handle("POST", self.path.split("?")[0], body)
                self._reply(out["status"], out["body"])

            def log_message(self, format: str, *_args: Any) -> None:
                pass

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._bound_port = int(self._httpd.server_address[1])
        self._thread = threading.Thread(target=self._httpd.serve_forever, daemon=True)
        self._thread.start()
        return self._bound_port

    def close(self) -> None:
        if self._httpd is not None:
            self._httpd.shutdown()
            self._httpd.server_close()
            self._thread.join(timeout=5)
            self._httpd = None

    @property
    def port_number(self) -> int:
        return self._bound_port
