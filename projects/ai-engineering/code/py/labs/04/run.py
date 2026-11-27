"""Lab 04 report: tokens per sample and the cost of an EXAMPLE workload. Offline; no API calls.

Run from code/py: uv run python labs/04/run.py [--solution]
"""

import sys

from prices import PRICES
from vocab import load_vocab

if sys.argv[1:] not in [[], ["--solution"]]:
    raise SystemExit("usage: run.py [--solution]")
if "--solution" in sys.argv:
    from solution.index import count_tokens, estimate_cost
else:
    from starter.index import count_tokens, estimate_cost

SAMPLES = {
    "English": "Count the tokens before you send a request, and the cost is easy to estimate.",
    "Japanese": "リクエストを送る前にトークンを数えれば、コストは簡単に見積もれます。",
    "Emoji": "Shipped it 🚀🎉 thanks team 🙌",
    "Code": "for (const part of parts) total += count(part.text);",
}
REQUESTS, OUTPUT_TOKENS = 1_000, 100

vocab = load_vocab()
print("Teaching tokenizer counts, not a provider's. EXAMPLE workload:")
print(f"{REQUESTS:,} requests, each with the sample as input and {OUTPUT_TOKENS} output tokens.")
counts = {name: count_tokens(text, vocab) for name, text in SAMPLES.items()}
for name, text in SAMPLES.items():
    print(f"{name:<9} {len(text):>3} chars {counts[name]:>3} tokens")
for price in PRICES:
    print(f"{price['label']} (checked {price['checked']}):")
    for name in SAMPLES:
        cost = REQUESTS * estimate_cost(counts[name], OUTPUT_TOKENS, price)
        print(f"  {name:<9} ${cost:.4f}")
