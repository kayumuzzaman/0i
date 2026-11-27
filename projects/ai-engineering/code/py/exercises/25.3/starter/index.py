"""Exercise 25.3 Starter: C2PA Manifest Inspector."""

from __future__ import annotations

from typing import TypedDict


class C2paManifest(TypedDict):
    claimGenerator: str
    signatureValid: bool
    signedAt: str


def validate_c2pa_manifest(_manifest: C2paManifest) -> bool:
    # TODO: Validate C2PA signature, claim generator, and timestamp
    return False
