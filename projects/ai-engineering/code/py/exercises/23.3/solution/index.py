"""Exercise 23.3 Solution: Domain Allowlist Validator."""

from __future__ import annotations

from urllib.parse import urlparse


def is_allowed_url(raw_url: str, allowed_domains: list[str]) -> bool:
    try:
        parsed = urlparse(raw_url)
        if parsed.scheme not in ("https", "http"):
            return False

        if parsed.username or parsed.password:
            return False

        hostname = (parsed.hostname or "").lower()
        if not hostname:
            return False

        for domain in allowed_domains:
            lower = domain.lower()
            if hostname == lower or hostname.endswith(f".{lower}"):
                return True
        return False
    except ValueError:
        return False
