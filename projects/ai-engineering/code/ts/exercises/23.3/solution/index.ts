export function isAllowedUrl(
  rawUrl: string,
  allowedDomains: string[],
): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }

    if (parsed.username || parsed.password) {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();
    return allowedDomains.some((domain) => {
      const lower = domain.toLowerCase();
      return hostname === lower || hostname.endsWith(`.${lower}`);
    });
  } catch {
    return false;
  }
}
