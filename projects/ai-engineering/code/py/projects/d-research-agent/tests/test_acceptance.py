"""Acceptance tests for Project D: Deep Research Agent (Python track).

Runs offline with cached Kestrel corpus and recorded provider reasoning.
A tripwire is placed on urllib/socket to verify offline execution.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, cast
from unittest.mock import patch

import pytest

from bookrun.target import load

agent_module = load("agent")
provider_module = load("provider")
tools_module = load("tools")
types_module = load("contracts")

DeepResearchAgent = agent_module.DeepResearchAgent
RecordedResearchProvider = provider_module.RecordedResearchProvider
RECORDED_TOPICS = provider_module.RECORDED_TOPICS
create_research_tool_registry = tools_module.create_research_tool_registry
create_corpus_search_tool = tools_module.create_corpus_search_tool

# An operator of the platform tenant: the recorded reports cite documents of two groups.
READER = {
    "tenantId": "kestrel-platform",
    "accessGroups": ["engineering", "support", "security", "finance"],
}


@pytest.fixture(autouse=True)
def offline_tripwire():
    """Ensure no real network requests are attempted during acceptance testing."""
    with patch("urllib.request.urlopen") as mock_urlopen:
        mock_urlopen.side_effect = RuntimeError(
            "Network access attempted during offline test"
        )
        yield


def test_research_agent_executes_plan_search_reflect_synthesize():
    """End-to-end research workflow executes plan, search, reflect, and synthesize."""
    steps_seen: list[str] = []

    def _on_step(e: dict[str, Any]) -> None:
        steps_seen.append(str(e.get("step", "")))

    agent = DeepResearchAgent(READER, on_step=_on_step)

    question = (
        "Analyze the Kestrel platform incident response procedures and webhook"
        " reliability architecture"
    )
    report = agent.run(question)

    assert report is not None
    assert "Kestrel Platform Architecture" in report["title"]
    assert len(report["sections"]) > 0
    assert len(report["references"]) >= 3

    assert "planning" in steps_seen
    assert "searching" in steps_seen
    assert "reading" in steps_seen
    assert "reflecting" in steps_seen
    assert "synthesizing" in steps_seen


def test_breaks_down_complex_question_into_subqueries():
    """Planning step breaks down research question into subqueries."""
    agent = DeepResearchAgent(READER)
    question = (
        "Analyze the Kestrel platform incident response procedures and webhook"
        " reliability architecture"
    )
    plan = agent.plan(question)

    assert plan["question"] == question
    assert len(plan["subqueries"]) >= 2
    assert isinstance(plan["strategy"], str)
    assert len(plan["strategy"]) > 0


def test_invokes_tools_via_tool_registry():
    """Tools execute safely through ToolRegistry with parameter validation."""
    registry = create_research_tool_registry(READER)
    assert registry.has("corpus_search")
    assert registry.has("hosted_search")
    assert registry.has("fetch_document")

    result = registry.execute(
        {
            "id": "call-1",
            "name": "corpus_search",
            "arguments": {"query": "Platform service map", "limit": 2},
        }
    )

    assert result["isError"] is False
    assert isinstance(result["result"], list)
    hits = result["result"]
    assert len(hits) > 0
    assert hits[0]["id"] == "KES-DOC-001"


def test_searches_cached_corpus_with_shared_retrieval():
    """Corpus search retrieves relevant Kestrel documents."""
    tool = create_corpus_search_tool(READER)
    hits = tool["execute"](query="Relay webhook delivery contract", limit=3)

    assert len(hits) > 0
    has_relay_doc = any(
        h["id"] in ("KES-DOC-005", "KES-DOC-001") for h in hits
    )
    assert has_relay_doc
    assert hits[0]["source"] == "corpus"


def test_tools_show_a_reader_only_their_own_documents():
    """Search and fetch apply the access rule of Project C."""
    engineer = {**READER, "accessGroups": ["engineering"]}
    registry = create_research_tool_registry(engineer)

    def call(name: str, arguments: dict[str, Any]) -> Any:
        return registry.execute({"id": "call-acl", "name": name, "arguments": arguments})

    # The best matches are Commerce, finance and security documents. None of them is listed.
    found = call(
        "corpus_search",
        {"query": "Commerce finance settlement reconciliation", "limit": 10},
    )
    ids = [hit["id"] for hit in found["result"]]
    assert len(ids) > 0
    allowed = [
        d["id"]
        for d in tools_module.load_full_documents()
        if d["tenant_id"] == "kestrel-platform" and "engineering" in d["access_groups"]
    ]
    assert all(doc_id in allowed for doc_id in ids)

    # Another tenant, another group: the same answer as for a document that does not exist.
    for doc_id in ("KES-DOC-032", "KES-DOC-011"):
        denied = call("fetch_document", {"docId": doc_id})
        assert denied["isError"] is True
        assert "not found" in denied["error"]
    assert call("fetch_document", {"docId": "KES-DOC-001"})["isError"] is False

    # The quarantined document stays out, also for a reader who has its group.
    quarantined = create_research_tool_registry(READER).execute(
        {
            "id": "call-quarantine",
            "name": "fetch_document",
            "arguments": {"docId": "KES-DOC-025"},
        }
    )
    assert quarantined["isError"] is True

    # A report that cites a document this reader could not read is rejected.
    deletion = next(
        t for t in RECORDED_TOPICS if "KES-DOC-011" in t["report"]["sourcesUsed"]
    )
    with pytest.raises(Exception, match="Citation verification failed"):
        DeepResearchAgent(engineer).run(deletion["plan"]["question"])


def test_compares_hosted_and_corpus_search():
    """Compares provider hosted search with corpus search."""
    agent = DeepResearchAgent(READER)
    query = "platform incident response protocols"
    comparison = agent.compare_search(query)

    assert len(comparison["corpusResults"]) > 0
    assert len(comparison["hostedResults"]) > 0
    assert comparison["corpusResults"][0]["source"] == "corpus"
    assert comparison["hostedResults"][0]["source"] == "hosted"
    assert comparison["hostedResults"][0]["id"].startswith("WEB-")


def test_reflection_identifies_gaps_and_triggers_followup():
    """Reflection identifies information gaps and returns follow-up queries."""
    provider = RecordedResearchProvider()
    agent = DeepResearchAgent(READER, provider=provider)
    question = (
        "Analyze the Kestrel platform incident response procedures and webhook"
        " reliability architecture"
    )
    plan = agent.plan(question)

    # Partial evidence missing KES-DOC-005
    partial_evidence = [
        {
            "docId": "KES-DOC-001",
            "title": "Platform service map",
            "snippet": "Relay delivers webhooks...",
            "query": "Platform service map",
        },
        {
            "docId": "KES-DOC-002",
            "title": "On-call handoff and incident roles",
            "snippet": "Support posts severity-one updates...",
            "query": "Incident commander roles",
        },
    ]

    reflection1 = agent.reflect(question, plan, partial_evidence)
    assert reflection1["isComplete"] is False
    assert len(reflection1["gaps"]) > 0
    assert (
        "Relay webhook delivery contract and retry policy"
        in reflection1["followUpQueries"]
    )

    # Full evidence including KES-DOC-005
    full_evidence = [
        *partial_evidence,
        {
            "docId": "KES-DOC-005",
            "title": "Relay webhook delivery contract",
            "snippet": "Relay delivers webhooks with retry policy...",
            "query": "Relay webhook delivery contract",
        },
    ]

    reflection2 = agent.reflect(question, plan, full_evidence)
    assert reflection2["isComplete"] is True
    assert len(reflection2["gaps"]) == 0


def test_complete_reflection_ends_the_loop():
    """A complete reflection ends the loop, also when it still suggests a query."""
    extra = "Relay webhook delivery contract history"
    calls: list[Any] = []

    class ChattyProvider(RecordedResearchProvider):
        def reflect(self, question: str, plan: Any, evidence: Any) -> Any:
            recorded: Any = super()
            reflection: dict[str, Any] = recorded.reflect(question, plan, evidence)
            calls.append(reflection)
            if reflection["isComplete"]:
                return {**reflection, "followUpQueries": [extra]}
            return reflection

    searched: list[str] = []

    def _on_step(e: dict[str, Any]) -> None:
        if e.get("step") == "searching":
            searched.append(json.dumps(e, default=str))

    agent = DeepResearchAgent(READER, provider=ChattyProvider(), on_step=_on_step)
    agent.run(
        "Analyze the Kestrel platform incident response procedures and webhook"
        " reliability architecture"
    )

    assert len(calls) == 2
    assert len(searched) > 0
    assert not any(extra in step for step in searched)


def test_synthesizes_report_with_valid_citations():
    """Generated report contains valid markdown citations matching sources."""
    agent = DeepResearchAgent(READER)
    question = (
        "Analyze the Kestrel platform incident response procedures and webhook"
        " reliability architecture"
    )
    report = agent.run(question)

    assert "[KES-DOC-001]" in report["rawMarkdown"]
    assert "[KES-DOC-002]" in report["rawMarkdown"]
    assert "[KES-DOC-005]" in report["rawMarkdown"]
    assert "KES-DOC-001" in report["sourcesUsed"]
    assert "KES-DOC-002" in report["sourcesUsed"]
    assert "KES-DOC-005" in report["sourcesUsed"]


def test_citation_verification_detects_hallucinations():
    """Citation verification catches hallucinated document citations."""
    agent = DeepResearchAgent(READER)
    evidence = [
        {
            "docId": "KES-DOC-001",
            "title": "Platform service map",
            "snippet": "...",
            "query": "...",
        }
    ]

    clean_report = {
        "question": "Test question",
        "title": "Test Report",
        "summary": "Summary",
        "sections": [
            {
                "title": "Section 1",
                "content": "Valid claim [KES-DOC-001].",
                "citations": ["KES-DOC-001"],
            }
        ],
        "references": [{"docId": "KES-DOC-001", "title": "Platform service map"}],
        "sourcesUsed": ["KES-DOC-001"],
        "rawMarkdown": "Valid claim [KES-DOC-001].",
    }

    clean_check = agent.verify_citations(clean_report, evidence)
    assert clean_check["valid"] is True
    assert len(clean_check["hallucinatedDocIds"]) == 0

    hallucinated_report = {
        **clean_report,
        "sections": [
            {
                "title": "Section 2",
                "content": "Invented claim [KES-DOC-999].",
                "citations": ["KES-DOC-999"],
            }
        ],
        "rawMarkdown": "Invented claim [KES-DOC-999].",
    }

    bad_check = agent.verify_citations(hallucinated_report, evidence)
    assert bad_check["valid"] is False
    assert "KES-DOC-999" in bad_check["hallucinatedDocIds"]


def test_citation_quotes_are_verbatim_substrings():
    """Every recorded report quote appears verbatim in its cited source, and
    the verifier rejects a fabricated quote even when the doc ID is real."""
    load_full_documents = tools_module.load_full_documents
    body_by_id = {d["id"]: d.get("body", "") for d in load_full_documents()}

    # 1. Every quote in every recorded report must be a verbatim substring.
    for topic in RECORDED_TOPICS:
        for ref in topic["report"]["references"]:
            quote = ref.get("quote")
            if not quote:
                continue
            body = body_by_id.get(ref["docId"])
            assert body is not None, f"missing source doc {ref['docId']}"
            assert quote in body, (
                f"quote for {ref['docId']} is not verbatim: {quote!r}"
            )

    # 2. The verifier must reject a fabricated quote even when the ID is real.
    agent = DeepResearchAgent(READER)
    evidence = [
        {
            "docId": "KES-DOC-001",
            "title": "Platform service map",
            "snippet": "...",
            "query": "...",
        }
    ]
    fabricated = {
        "question": "Q",
        "title": "T",
        "summary": "S",
        "sections": [
            {
                "title": "s",
                "content": "claim [KES-DOC-001].",
                "citations": ["KES-DOC-001"],
            }
        ],
        "references": [
            {
                "docId": "KES-DOC-001",
                "title": "Platform service map",
                "quote": "Relay guarantees exactly-once delivery with zero retries.",
            }
        ],
        "sourcesUsed": ["KES-DOC-001"],
        "rawMarkdown": "claim [KES-DOC-001].",
    }
    check = agent.verify_citations(fabricated, evidence)
    assert check["valid"] is False
    assert "KES-DOC-001" in check["unverifiedQuotes"]


def test_gold_answers_never_leak_into_prompts():
    """Serialized provider requests are checked against the real gold questions file."""
    # Read the actual fixture, not a hard-coded sentinel: a vacuous check would
    # pass even if the fixture were empty or the answers had changed.
    gold_path = (
        Path(__file__).resolve().parents[4]
        / "shared"
        / "kestrel"
        / "full"
        / "questions.jsonl"
    )
    gold_rows = [
        json.loads(line)
        for line in gold_path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    gold_answers = [
        row["reference_answer"]
        for row in gold_rows
        if len(row.get("reference_answer", "")) > 20
    ]
    assert len(gold_answers) > 50

    provider = RecordedResearchProvider()
    agent = DeepResearchAgent(READER, provider=provider)
    for topic in RECORDED_TOPICS:
        agent.run(topic["plan"]["question"])

    assert len(provider.requests) > 0
    forbidden_keys = {
        "reference_answer",
        "referenceAnswer",
        "relevant_doc_ids",
        "relevantDocIds",
        "gold",
        "split",
    }

    def keys_of(value: object) -> list[str]:
        out: list[str] = []
        if isinstance(value, dict):
            for key, child in cast(dict[object, object], value).items():
                out.append(str(key))
                out.extend(keys_of(child))
            return out
        if isinstance(value, list):
            for child in cast(list[object], value):
                out.extend(keys_of(child))
            return out
        return []

    for req in provider.requests:
        payload_str = json.dumps(req["payload"])
        for answer in gold_answers:
            assert answer not in payload_str, (
                f"gold answer leaked into a {req['type']} request: {answer[:60]}"
            )
        for key in keys_of(req["payload"]):
            assert key not in forbidden_keys, (
                f"forbidden field {key} in {req['type']} request"
            )


def test_offline_mode_runs_without_network_or_keys():
    """Agent operates completely offline without network requests."""
    agent = DeepResearchAgent(READER)
    question = (
        "Compare document permission authorities between Atlas, Finch, and the"
        " primary database"
    )
    report = agent.run(question)

    assert report is not None
    assert "KES-DOC-001" in report["sourcesUsed"]
    assert "KES-DOC-008" in report["sourcesUsed"]


# Live mode is the solution's own extra: a starter has no provider for it.
LIVE_PROVIDER: Any = getattr(provider_module, "LiveResearchProvider", None)


@pytest.mark.skipif(LIVE_PROVIDER is None, reason="only the solution has live mode")
def test_live_mode_reads_whole_documents_and_may_quote_them() -> None:
    """A live model gets each document's full text, and a report may copy a sentence of it."""
    prompts: list[str] = []
    quoted: list[str] = []

    class ScriptedModel:
        def chat(self, messages: list[Any], options: Any = None) -> dict[str, str]:
            prompt = messages[-1]["content"]
            prompts.append(prompt)
            kind = options["structuredOutput"]["name"]
            if kind == "plan":
                reply: dict[str, Any] = {"subqueries": ["Relay webhook delivery contract"], "strategy": "s"}
            elif kind == "reflect":
                reply = {"isComplete": True, "gaps": [], "followUpQueries": [], "critique": ""}
            else:
                quoted.extend(q for q in provider_module.authored_quotes() if q in prompt)
                doc_id = re.findall(r"\[(KES-DOC-\d+)\]", prompt)[0]
                section = {"title": "Delivery", "content": quoted[0], "citations": [doc_id]}
                reply = {"title": "Report", "summary": "s", "sections": [section]}
            return {"text": json.dumps(reply)}

    agent = DeepResearchAgent(READER, provider=LIVE_PROVIDER(ScriptedModel()))
    report = agent.run("How does Relay deliver webhooks?")
    # The sentences that the recorded reports quote stand past the first 300 characters.
    assert quoted
    assert report["sections"][0]["content"] == quoted[0]


def test_mutation_authored_quote_in_request_is_rejected() -> None:
    """The verifier fails when an authored quote reaches a provider request."""
    authored_quotes = provider_module.authored_quotes
    agent = DeepResearchAgent(READER)
    question = (
        "Analyze the Kestrel platform incident response procedures and webhook"
        " reliability architecture"
    )
    report = agent.run(question)
    evidence = [
        {"docId": doc_id, "title": doc_id, "snippet": "...", "query": "test"}
        for doc_id in report["sourcesUsed"]
    ]
    clean = agent.verify_citations(report, evidence)
    assert clean["valid"] is True
    assert clean["authoredTextInRequests"] is False

    provider = agent.get_provider()
    provider.requests.append(
        {
            "type": "reflect",
            "payload": {"question": question, "quote": authored_quotes()[0]},
            "timestamp": "test",
        }
    )
    mutated = agent.verify_citations(report, evidence, provider.requests)
    assert mutated["valid"] is False
    assert mutated["authoredTextInRequests"] is True


def test_mutation_hosted_search_fails_closed_for_unrecorded_query() -> None:
    registry = create_research_tool_registry(READER)
    result = registry.execute(
        {
            "id": "call-hosted-mutation",
            "name": "hosted_search",
            "arguments": {"query": "a query that was never recorded"},
        }
    )
    assert result["isError"] is False
    assert result["result"] == []


def test_handles_tool_errors_gracefully():
    """Tool errors are trapped safely and returned with error descriptions."""
    registry = create_research_tool_registry(READER)

    # 1. Unknown tool
    unknown_res = registry.execute(
        {
            "id": "call-err-1",
            "name": "unknown_tool",
            "arguments": {},
        }
    )
    assert unknown_res["isError"] is True
    assert 'Tool "unknown_tool" not found' in (unknown_res.get("error") or "")

    # 2. Missing required parameters
    missing_res = registry.execute(
        {
            "id": "call-err-2",
            "name": "corpus_search",
            "arguments": {},
        }
    )
    assert missing_res["isError"] is True
    assert 'Missing required parameter: "query"' in (
        missing_res.get("error") or ""
    )

    # 3. Document not found
    not_found_res = registry.execute(
        {
            "id": "call-err-3",
            "name": "fetch_document",
            "arguments": {"docId": "NON-EXISTENT-DOC"},
        }
    )
    assert not_found_res["isError"] is True
    assert "not found" in (not_found_res.get("error") or "").lower()
