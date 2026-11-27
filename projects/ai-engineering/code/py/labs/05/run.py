import json
import os
import sys
from datetime import UTC, datetime

from complete import PROMPT, PROVENANCE, complete, live_model

if sys.argv[1:] not in [[], ["--solution"]]:
    raise SystemExit("usage: run.py [--solution]")
if "--solution" in sys.argv:
    from solution.index import summarize
else:
    from starter.index import summarize

live = os.environ.get("LIVE") == "1"
try:
    print(
        f"LIVE {os.environ.get('BACKEND')}: {live_model()}; {datetime.now(UTC).isoformat(timespec='milliseconds').replace('+00:00', 'Z')}"
        if live
        else PROVENANCE
    )
except ValueError as error:
    raise SystemExit(str(error)) from None
temperatures = (
    [None]
    if live and os.environ.get("BACKEND") == "openai"
    else [0.2, 1]
    if live
    else [0.2, 1, None]
)
for temperature in temperatures:
    rows = [complete(PROMPT, 64, trial, temperature) for trial in range(5)]
    print(
        json.dumps(
            {
                "setting": temperature if temperature is not None else "default",
                "rows": rows,
                "summary": summarize(rows),
            },
            separators=(",", ":"),
        )
    )
