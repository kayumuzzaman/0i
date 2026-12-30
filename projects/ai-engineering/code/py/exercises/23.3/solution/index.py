"""Exercise 23.3 Solution: Domain Allowlist Validator."""

from __future__ import annotations

import re
from urllib.parse import urlparse

# Letters, digits, dots and hyphens. urlparse leaves anything else in the host, and a browser
# may read it in another way: it opens "https://evil.example\\.kestrel.internal" at evil.example.
HOSTNAME = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)*")


def is_allowed_url(raw_url: str, allowed_domains: list[str]) -> bool:
    try:
        if re.search(r"[\x00-\x20\x7f]", raw_url):
            return False  # urlparse drops tabs and line breaks before it looks

        parsed = urlparse(raw_url)
        if parsed.scheme != "https":
            return False

        if parsed.username or parsed.password:
            return False

        hostname = (parsed.hostname or "").lower()
        if not HOSTNAME.fullmatch(hostname):
            return False

        for domain in allowed_domains:
            lower = domain.lower()
            if hostname == lower or hostname.endswith(f".{lower}"):
                return True
        return False
    except ValueError:
        return False
