"""Chapter 31's example: trace an LLM call and a tool call, and export OTLP/JSON.

Run it with ``uv run python examples/31/otel_export.py`` from ``code/py``. The
output is recorded in ``otel_export.txt``, and the TypeScript twin prints the
same lines and writes byte-identical export files.

It records two requests to Kestrel's docs assistant as OpenTelemetry spans that
follow the GenAI semantic conventions: a server span for the HTTP request, a
retrieval span, two ``chat`` client spans for the model calls and an
``execute_tool`` span for the tool call between them. In the second request the
tool times out. Then it encodes the spans as OTLP/JSON, one ``TracesData``
object per line, which is the format of the OpenTelemetry file exporter and of
the body of an OTLP/HTTP request with ``Content-Type: application/json``.

**What is real and what is not.** The OpenTelemetry SDK is not installed for
this book, so this is a small tracer written with the standard library. The
span names, attributes, kinds and status codes follow the conventions, and the
encoding follows the OTLP/JSON rules (hex ids, integer enums, 64-bit integers
as decimal strings); the test file checks those rules. The model calls are not
made: their token counts and timings are EXAMPLE values, and a fixed clock and
seeded ids make the output repeatable. ``--out FILE`` writes the export.
``--send URL`` posts it to an OTLP/HTTP endpoint such as a local collector on
``http://localhost:4318/v1/traces``; the repository's run-untested.yml check
does that against a real collector, which the book's machine does not have.
"""

from __future__ import annotations

import hashlib
import json
import sys
import urllib.request
from dataclasses import dataclass, field
from typing import Any

# 2026-12-27T09:00:00Z, in nanoseconds since the Unix epoch.
START_NS = 1_798_362_000 * 1_000_000_000
KIND = {"INTERNAL": 1, "SERVER": 2, "CLIENT": 3}
STATUS_ERROR = 2
RESOURCE = {"service.name": "kestrel-docs-assistant", "deployment.environment.name": "dev"}
SCOPE = {"name": "kestrel.docs-assistant", "version": "0.1.0"}
MODEL = "llama3.2"

Value = str | int | bool | list[str]


@dataclass
class Span:
    trace_id: str
    span_id: str
    parent_id: str | None
    name: str
    kind: str
    start_ms: int
    end_ms: int = 0
    attributes: dict[str, Value] = field(default_factory=dict[str, Value])
    error: str | None = None


# region tracer
class Tracer:
    """Just enough of a tracer: ids from a seed, times from a fixed clock, spans kept in order."""

    def __init__(self, seed: str) -> None:
        self.seed = seed
        self.trace_id = hashlib.sha256(f"trace:{seed}".encode()).hexdigest()[:32]
        self.count = 0
        self.spans: list[Span] = []

    def start(self, name: str, kind: str, at_ms: int, parent: Span | None = None,
              **attributes: Value) -> Span:
        self.count += 1
        span_id = hashlib.sha256(f"span:{self.seed}:{self.count}".encode()).hexdigest()[:16]
        span = Span(self.trace_id, span_id, parent.span_id if parent else None, name, kind, at_ms,
                    attributes=dict(attributes))
        self.spans.append(span)
        return span

    @staticmethod
    def end(span: Span, at_ms: int, error: str | None = None, **attributes: Value) -> None:
        span.end_ms = at_ms
        span.attributes.update(attributes)
        span.error = error
# endregion tracer


# region request
def traced_request(seed: str, tool_fails: bool) -> Tracer:
    """One request to the docs assistant ("may we close this incident?"), recorded with the GenAI conventions.

    Prompts and replies are not recorded: the conventions make message content opt-in.
    """
    t = Tracer(seed)
    conversation = f"conv-{seed}"
    root = t.start("POST /ask", "SERVER", 0, None, **{
        "http.request.method": "POST", "http.route": "/ask", "gen_ai.conversation.id": conversation})

    retrieval = t.start("retrieval", "INTERNAL", 5, root, **{
        "gen_ai.operation.name": "retrieval", "gen_ai.data_source.id": "kestrel-docs",
        "gen_ai.retrieval.top_k": 3})
    t.end(retrieval, 90)

    def chat(at_ms: int) -> Span:
        return t.start(f"chat {MODEL}", "CLIENT", at_ms, root, **{
            "gen_ai.operation.name": "chat", "gen_ai.provider.name": "ollama",
            "gen_ai.request.model": MODEL, "server.address": "localhost", "server.port": 11434,
            "gen_ai.conversation.id": conversation})

    first = chat(92)
    t.end(first, 700, None, **{"gen_ai.response.model": MODEL, "gen_ai.usage.input_tokens": 812,
                               "gen_ai.usage.output_tokens": 24,
                               "gen_ai.response.finish_reasons": ["tool_calls"]})

    tool = t.start("execute_tool get_ticket", "INTERNAL", 702, root, **{
        "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "get_ticket",
        "gen_ai.tool.type": "function", "gen_ai.tool.call.id": f"call-{seed}-1"})
    if tool_fails:
        t.end(tool, 5702, "get_ticket timed out after 5000 ms", **{"error.type": "timeout"})
    else:
        t.end(tool, 760)

    second = chat(tool.end_ms + 2)
    output_tokens = 18 if tool_fails else 61
    t.end(second, tool.end_ms + (600 if tool_fails else 880), None, **{
        "gen_ai.response.model": MODEL, "gen_ai.usage.input_tokens": 940 if tool_fails else 903,
        "gen_ai.usage.output_tokens": output_tokens, "gen_ai.response.finish_reasons": ["stop"]})

    t.end(root, second.end_ms + 10, None, **{"http.response.status_code": 200})
    return t
# endregion request


# region encode
def any_value(v: Value) -> dict[str, Any]:
    """OTLP/JSON AnyValue: 64-bit integers are decimal strings, arrays wrap their values."""
    if isinstance(v, bool):
        return {"boolValue": v}
    if isinstance(v, int):
        return {"intValue": str(v)}
    if isinstance(v, list):
        return {"arrayValue": {"values": [any_value(x) for x in v]}}
    return {"stringValue": v}


def key_values(attrs: dict[str, Value]) -> list[dict[str, Any]]:
    return [{"key": k, "value": any_value(v)} for k, v in attrs.items()]


def encode_span(s: Span) -> dict[str, Any]:
    out: dict[str, Any] = {"traceId": s.trace_id, "spanId": s.span_id}
    if s.parent_id:
        out["parentSpanId"] = s.parent_id
    out.update({
        "name": s.name,
        "kind": KIND[s.kind],
        "startTimeUnixNano": str(START_NS + s.start_ms * 1_000_000),
        "endTimeUnixNano": str(START_NS + s.end_ms * 1_000_000),
        "attributes": key_values(s.attributes),
        "status": {"code": STATUS_ERROR, "message": s.error} if s.error else {},
    })
    return out


def traces_data(tracer: Tracer) -> dict[str, Any]:
    """One TracesData object: resource, then instrumentation scope, then spans."""
    return {"resourceSpans": [{
        "resource": {"attributes": key_values(dict(RESOURCE))},
        "scopeSpans": [{"scope": dict(SCOPE), "spans": [encode_span(s) for s in tracer.spans]}],
    }]}
# endregion encode


def export_lines(tracers: list[Tracer]) -> str:
    """The file exporter's format: one compact JSON object per line, each ending in a newline."""
    return "".join(json.dumps(traces_data(t), separators=(",", ":")) + "\n" for t in tracers)


# region check
def check_line(line: str) -> list[str]:
    """The OTLP/JSON rules this exporter promises, checked on what it wrote."""
    problems: list[str] = []
    data = json.loads(line)
    spans = [s for rs in data["resourceSpans"] for ss in rs["scopeSpans"] for s in ss["spans"]]
    ids = {s["spanId"] for s in spans}
    hexdigits = set("0123456789abcdef")
    for s in spans:
        if len(s["traceId"]) != 32 or not set(s["traceId"]) <= hexdigits:
            problems.append(f"{s['name']}: traceId is not 32 hex digits")
        if len(s["spanId"]) != 16 or not set(s["spanId"]) <= hexdigits:
            problems.append(f"{s['name']}: spanId is not 16 hex digits")
        if "parentSpanId" in s and s["parentSpanId"] not in ids:
            problems.append(f"{s['name']}: parent is not in this trace")
        if not isinstance(s["kind"], int):
            problems.append(f"{s['name']}: kind is not an integer")
        if not (isinstance(s["startTimeUnixNano"], str) and s["startTimeUnixNano"].isdigit()):
            problems.append(f"{s['name']}: start time is not a decimal string")
        if int(s["endTimeUnixNano"]) < int(s["startTimeUnixNano"]):
            problems.append(f"{s['name']}: ends before it starts")
        names = {a["key"] for a in s["attributes"]}
        if s["name"].startswith(("chat ", "execute_tool ")) and "gen_ai.operation.name" not in names:
            problems.append(f"{s['name']}: no gen_ai.operation.name")
    return problems
# endregion check


def attr(span: dict[str, Any], key: str) -> Any:
    for a in span["attributes"]:
        if a["key"] == key:
            v = a["value"]
            if "intValue" in v:
                return int(v["intValue"])
            if "arrayValue" in v:
                return [x["stringValue"] for x in v["arrayValue"]["values"]]
            return next(iter(v.values()))
    return None


def show_tree(tracer: Tracer) -> None:
    depth: dict[str | None, int] = {None: -1}
    for s in tracer.spans:
        depth[s.span_id] = depth[s.parent_id] + 1
        notes: list[str] = []
        if "gen_ai.usage.input_tokens" in s.attributes:
            notes.append(f"in {s.attributes['gen_ai.usage.input_tokens']}, out {s.attributes['gen_ai.usage.output_tokens']}")
            notes.append(f"finish {','.join(s.attributes['gen_ai.response.finish_reasons'])}")  # type: ignore[arg-type]
        if "http.response.status_code" in s.attributes:
            notes.append(f"HTTP {s.attributes['http.response.status_code']}")
        if s.error:
            notes.append(f"ERROR {s.attributes['error.type']}: {s.error}")
        label = f"{'  ' * depth[s.span_id]}{s.name} [{s.kind}]"
        print(f"  {label:<36} {s.start_ms:>5}-{s.end_ms:<5} ms  {'; '.join(notes)}".rstrip())


def main(argv: list[str]) -> int:
    tracers = [
        traced_request("001", tool_fails=False),
        traced_request("002", tool_fails=True),
    ]
    for i, t in enumerate(tracers, 1):
        print(f"=== Trace {i}: trace id {t.trace_id} ===")
        show_tree(t)
        print()

    print("=== One span as OTLP/JSON (the first chat span of trace 1) ===")
    print(json.dumps(encode_span(tracers[0].spans[2]), indent=2))
    print()

    text = export_lines(tracers)
    problems = [p for line in text.splitlines() for p in check_line(line)]
    print("=== The export ===")
    print(f"{len(text.splitlines())} lines, {len(text.encode())} bytes, sha256 {hashlib.sha256(text.encode()).hexdigest()[:16]}")
    print(f"format checks: {'all passed' if not problems else '; '.join(problems)}")
    print()

    print("=== Reading it back: what an observability backend computes ===")
    price_in, price_out = 1.00, 4.00  # EXAMPLE prices per million tokens, not any provider's
    for line in text.splitlines():
        spans = json.loads(line)["resourceSpans"][0]["scopeSpans"][0]["spans"]
        root = next(s for s in spans if "parentSpanId" not in s)
        chats = [s for s in spans if attr(s, "gen_ai.operation.name") == "chat"]
        tools = [s for s in spans if attr(s, "gen_ai.operation.name") == "execute_tool"]
        tokens_in = sum(attr(s, "gen_ai.usage.input_tokens") for s in chats)
        tokens_out = sum(attr(s, "gen_ai.usage.output_tokens") for s in chats)
        ms = (int(root["endTimeUnixNano"]) - int(root["startTimeUnixNano"])) // 1_000_000
        failed = [attr(s, "gen_ai.tool.name") for s in tools if s["status"].get("code") == STATUS_ERROR]
        cost = tokens_in / 1e6 * price_in + tokens_out / 1e6 * price_out
        print(f"trace {root['traceId'][:8]}: {ms} ms, HTTP {attr(root, 'http.response.status_code')}, "
              f"{len(chats)} model calls, tokens in {tokens_in} out {tokens_out}, "
              f"cost ${cost:.6f} at EXAMPLE prices, failed tools: {', '.join(failed) or 'none'}")
    print()

    if "--out" in argv:
        path = argv[argv.index("--out") + 1]
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        print(f"wrote {path}")
    if "--send" in argv:
        url = argv[argv.index("--send") + 1]
        for line in text.splitlines():
            req = urllib.request.Request(url, data=line.encode(), method="POST",
                                         headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(req) as resp:
                print(f"sent one trace to {url}: HTTP {resp.status}")
    if "--out" not in argv and "--send" not in argv:
        print("pass --out traces.jsonl to write the file, or --send http://localhost:4318/v1/traces")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
