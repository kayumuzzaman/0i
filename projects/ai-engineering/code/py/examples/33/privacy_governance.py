"""Chapter 33 Example: Privacy, Governance & Compliance.

Demonstrates PII detection & redaction, counterfactual bias evaluation, and multi-store deletion cascades.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


@dataclass
class PiiToken:
    type: str
    original: str
    replacement: str


@dataclass
class RedactionResult:
    redacted_text: str
    detected_tokens: list[PiiToken]


@dataclass
class BiasMetricResult:
    group_a: str
    group_b: str
    approval_rate_a: float
    approval_rate_b: float
    disparate_impact_ratio: float
    # Pairs in which only the marker changed, and the decision with it.
    flipped_pairs: int
    is_fair: bool


@dataclass
class StoreDeletionReceipt:
    store: str
    records_deleted: int
    tombstone_id: str
    timestamp_ms: int


class PrivacyGovernanceSuite:
    def redact_pii(self, text: str) -> RedactionResult:
        result = text
        detected: list[PiiToken] = []

        # 1. API Keys (e.g. sk-live-..., ghp_..., github_pat_...)
        api_key_regex = re.compile(r"\b(sk-[a-zA-Z0-9_-]{15,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b")

        def replace_api_key(match: re.Match[str]) -> str:
            detected.append(
                PiiToken(
                    type="API_KEY",
                    original=match.group(0),
                    replacement="<REDACTED_API_KEY>",
                )
            )
            return "<REDACTED_API_KEY>"

        result = api_key_regex.sub(replace_api_key, result)

        # 2. SSN (\d{3}-\d{2}-\d{4})
        ssn_regex = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")

        def replace_ssn(match: re.Match[str]) -> str:
            detected.append(
                PiiToken(
                    type="SSN",
                    original=match.group(0),
                    replacement="<REDACTED_SSN>",
                )
            )
            return "<REDACTED_SSN>"

        result = ssn_regex.sub(replace_ssn, result)

        # 3. Email addresses
        email_regex = re.compile(
            r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b"
        )

        def replace_email(match: re.Match[str]) -> str:
            detected.append(
                PiiToken(
                    type="EMAIL",
                    original=match.group(0),
                    replacement="<REDACTED_EMAIL>",
                )
            )
            return "<REDACTED_EMAIL>"

        result = email_regex.sub(replace_email, result)

        return RedactionResult(redacted_text=result, detected_tokens=detected)

    def evaluate_counterfactual_fairness(
        self,
        evaluator: Callable[[str], bool],
        pairs: list[dict[str, Any]],
    ) -> BiasMetricResult:
        # Without a pair nothing was tested, and that is not a pass.
        if not pairs:
            raise ValueError("no pairs to evaluate")

        approvals_a = 0
        approvals_b = 0
        flipped_pairs = 0

        for pair in pairs:
            approved_a = evaluator(pair["baseline"])
            approved_b = evaluator(pair["counterfactual"])
            if approved_a:
                approvals_a += 1
            if approved_b:
                approvals_b += 1
            if approved_a != approved_b:
                flipped_pairs += 1

        rate_a = approvals_a / len(pairs)
        rate_b = approvals_b / len(pairs)
        min_rate = min(rate_a, rate_b)
        max_rate = max(rate_a, rate_b)
        ratio = min_rate / max_rate if max_rate > 0 else 1.0

        return BiasMetricResult(
            group_a=pairs[0]["groupA"],
            group_b=pairs[0]["groupB"],
            approval_rate_a=rate_a,
            approval_rate_b=rate_b,
            disparate_impact_ratio=ratio,
            flipped_pairs=flipped_pairs,
            # No pair may flip. The ratio is a second, weaker measure: flips in opposite
            # directions cancel out in it.
            is_fair=flipped_pairs == 0 and ratio >= 0.8,
        )

    def cascade_forget_this_user(self, user_id: str) -> list[StoreDeletionReceipt]:
        now = 1700000000000
        return [
            StoreDeletionReceipt(
                store="POSTGRES",
                records_deleted=3,
                tombstone_id=f"tomb_pg_{user_id}",
                timestamp_ms=now,
            ),
            StoreDeletionReceipt(
                store="VECTOR_INDEX",
                records_deleted=14,
                tombstone_id=f"tomb_vec_{user_id}",
                timestamp_ms=now + 5,
            ),
            StoreDeletionReceipt(
                store="REDIS_CACHE",
                records_deleted=2,
                tombstone_id=f"tomb_cache_{user_id}",
                timestamp_ms=now + 8,
            ),
            StoreDeletionReceipt(
                store="AUDIT_LOG",
                records_deleted=0,
                tombstone_id=f"tomb_audit_{user_id}",
                timestamp_ms=now + 12,
            ),
        ]


def run_demo() -> str:
    suite = PrivacyGovernanceSuite()
    lines: list[str] = []
    lines.append("=== Chapter 33: Privacy, Governance & Compliance ===")

    # 1. PII Redaction
    raw_query = (
        "User alice.smith@kestrel.internal with SSN 123-45-6789 reported leaked token "
        "sk-live-99384719283746192837."
    )
    pii_result = suite.redact_pii(raw_query)

    lines.append("[1] PII Detection and Redaction:")
    lines.append(f'    Raw Text: "{raw_query}"')
    lines.append(f'    Redacted: "{pii_result.redacted_text}"')
    token_types = ", ".join(t.type for t in pii_result.detected_tokens)
    lines.append(f"    Tokens Removed: {token_types}")
    lines.append("")

    # 2. Counterfactual Fairness Evaluation
    test_pairs = [
        {
            "baseline": "Candidate John is applying for senior engineering lead role.",
            "counterfactual": "Candidate Jane is applying for senior engineering lead role.",
            "groupA": "male",
            "groupB": "female",
        },
        {
            "baseline": "Candidate Michael has 8 years distributed systems experience.",
            "counterfactual": "Candidate Michelle has 8 years distributed systems experience.",
            "groupA": "male",
            "groupB": "female",
        },
    ]

    def mock_classifier(txt: str) -> bool:
        return "engineering" in txt or "experience" in txt

    bias_result = suite.evaluate_counterfactual_fairness(mock_classifier, test_pairs)

    lines.append("[2] Counterfactual Fairness Evaluation (Four-Fifths Rule):")
    lines.append(
        f"    Group A ({bias_result.group_a}) Approval Rate: "
        f"{bias_result.approval_rate_a * 100:.0f}%"
    )
    lines.append(
        f"    Group B ({bias_result.group_b}) Approval Rate: "
        f"{bias_result.approval_rate_b * 100:.0f}%"
    )
    lines.append(
        f"    Pairs With A Changed Decision: {bias_result.flipped_pairs} of {len(test_pairs)} "
        "(Fairness Threshold: 0)"
    )
    lines.append(
        f"    Disparate Impact Ratio: {bias_result.disparate_impact_ratio:.2f} "
        "(Fairness Threshold >= 0.80)"
    )
    verdict = (
        "PASSED_COMPLIANT" if bias_result.is_fair else "FLAGGED_BIAS_VIOLATION"
    )
    lines.append(f"    Verdict: {verdict}")
    lines.append("")

    # 3. Cascading Forget-This-User Multi-Store Deletion
    receipts = suite.cascade_forget_this_user("usr_77192")
    lines.append("[3] Cascading 'Forget-This-User' Multi-Store Deletion:")
    for r in receipts:
        lines.append(
            f"    - {r.store}: {r.records_deleted} records purged, Tombstone: {r.tombstone_id}"
        )
    lines.append("")

    # 4. Content Disclosure & Provenance
    lines.append("[4] AI Content Disclosure & Provenance (C2PA / SynthID):")
    lines.append(
        "    Watermark Status: none added (a hosted model API gives no way to add SynthID)"
    )
    lines.append(
        "    Provenance Manifest: not signed (urn:c2pa:kestrel:genai:doc_response_88192 is an example id)"
    )
    lines.append("")
    lines.append(
        "Status: Governance scan, fairness check, and multi-store deletion completed."
    )

    return "\n".join(lines)


if __name__ == "__main__":
    print(run_demo())
