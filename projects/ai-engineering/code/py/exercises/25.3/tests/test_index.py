"""Tests for Exercise 25.3: C2PA Manifest Inspector."""

from __future__ import annotations

from bookrun.target import load

ex = load("index")


def test_approves_valid_manifests() -> None:
    valid = ex.validate_c2pa_manifest({
        "claimGenerator": "Adobe Content Authenticity Initiative",
        "signatureValid": True,
        "signedAt": "2026-11-20T14:30:00Z",
    })
    assert valid is True


def test_rejects_invalid_signatures_or_data() -> None:
    assert ex.validate_c2pa_manifest({
        "claimGenerator": "Adobe CAI",
        "signatureValid": False,
        "signedAt": "2026-11-20T14:30:00Z",
    }) is False

    assert ex.validate_c2pa_manifest({
        "claimGenerator": "",
        "signatureValid": True,
        "signedAt": "2026-11-20T14:30:00Z",
    }) is False

    assert ex.validate_c2pa_manifest({
        "claimGenerator": "Adobe CAI",
        "signatureValid": True,
        "signedAt": "invalid-timestamp",
    }) is False
