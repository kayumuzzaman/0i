"""Exercise 25.3 Solution: C2PA Manifest Inspector."""

from __future__ import annotations

from datetime import datetime
from typing import TypedDict


class C2paManifest(TypedDict):
    claimGenerator: str
    signatureValid: bool
    signedAt: str


def validate_c2pa_manifest(manifest: C2paManifest) -> bool:
    if not manifest.get("signatureValid", False):
        return False

    gen = manifest.get("claimGenerator", "").strip()
    if not gen:
        return False

    signed_at = manifest.get("signedAt", "")
    try:
        datetime.fromisoformat(signed_at)
        return "T" in signed_at  # a date with no time is not a date-time
    except (ValueError, TypeError):
        return False
