"""Chapter 34: what a feature costs, worked from the provider's price list.

Prices are US dollars per million tokens, copied from Anthropic's pricing page on
27 December 2026 (see the chapter's Verified detail box). The traffic numbers are the
chapter's EXAMPLE workload for Lore, not measurements. Prints the same lines as cost.ts.
"""

from __future__ import annotations

from dataclasses import dataclass


# region prices
@dataclass(frozen=True)
class Price:
    model: str
    input: float  # $ per million uncached input tokens
    output: float
    cache_write_5m: float  # writing a prefix to the 5-minute cache
    cache_read: float  # a cache hit


PRICES = {
    "sonnet": Price("claude-sonnet-5-6", 2, 10, 2.5, 0.1),
    "haiku": Price("claude-haiku-5-5", 0.1, 0.5, 0.125, 0.01),
    "haiku_long": Price("claude-haiku-5-5 (prompt over 100k)", 0.5, 2.5, 0.625, 0.05),
}
BATCH_DISCOUNT = 0.5  # the Batch API charges half, input and output
# endregion prices


# region estimate
@dataclass(frozen=True)
class Usage:
    cached_prefix: int  # tokens of the shared prefix (system prompt, tools, examples)
    fresh_input: int  # tokens that change per request (question, retrieved chunks)
    output: int


def request_cost(u: Usage, p: Price, cache: str, batch: bool = False) -> float:
    """Cost of one request. ``cache`` is "none", "write" (first request) or "hit"."""
    prefix_rate = {"none": p.input, "write": p.cache_write_5m, "hit": p.cache_read}[
        cache
    ]
    dollars = (
        u.cached_prefix * prefix_rate + u.fresh_input * p.input + u.output * p.output
    ) / 1_000_000
    return dollars * BATCH_DISCOUNT if batch else dollars


def blended_cost(u: Usage, p: Price, hit_rate: float) -> float:
    """Average cost when a fraction ``hit_rate`` of requests find the prefix in the cache."""
    return hit_rate * request_cost(u, p, "hit") + (1 - hit_rate) * request_cost(
        u, p, "write"
    )


# endregion estimate


# region scenarios
def scenarios() -> list[str]:
    chat = Usage(cached_prefix=5_000, fresh_input=1_500, output=350)
    per_month = 200_000  # Lore's chat requests in a month (EXAMPLE)
    hit_rate = 0.95  # assumed: steady traffic keeps the 5-minute cache warm
    sonnet_none = request_cost(chat, PRICES["sonnet"], "none")
    sonnet_cached = blended_cost(chat, PRICES["sonnet"], hit_rate)
    haiku_cached = blended_cost(chat, PRICES["haiku"], hit_rate)
    routed = 0.3 * sonnet_cached + 0.7 * haiku_cached

    def money(x: float) -> str:
        return f"${x:.6f}"

    def month(x: float) -> str:
        return f"${x * per_month:9.2f}"

    out = [
        (
            f"chat request: {chat.cached_prefix} prefix + {chat.fresh_input} fresh input + "
            f"{chat.output} output tokens, {per_month} a month"
        ),
        f"A  Sonnet, no caching               {money(sonnet_none)} a request  {month(sonnet_none)} a month",
        f"B  Sonnet, prefix cached (95% hits) {money(sonnet_cached)} a request  {month(sonnet_cached)} a month",
        f"C  B, with 70% routed to Haiku      {money(routed)} a request  {month(routed)} a month",
    ]
    summary = Usage(cached_prefix=0, fresh_input=2_000, output=200)
    nightly = 100_000
    realtime = request_cost(summary, PRICES["sonnet"], "none") * nightly
    batched = request_cost(summary, PRICES["sonnet"], "none", batch=True) * nightly
    out.append(
        f"nightly summaries of {nightly} tickets on Sonnet: realtime ${realtime:.2f}, Batch API ${batched:.2f}"
    )
    long = Usage(cached_prefix=0, fresh_input=120_000, output=1_000)
    out.append(
        f"one 120k-token prompt: Haiku {money(request_cost(long, PRICES['haiku_long'], 'none'))}, "
        f"Sonnet {money(request_cost(long, PRICES['sonnet'], 'none'))}"
    )
    return out


# endregion scenarios

if __name__ == "__main__":
    for line in scenarios():
        print(line)
