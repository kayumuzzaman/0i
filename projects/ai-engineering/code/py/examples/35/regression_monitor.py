"""Chapter 35: alerting on a model regression with SLO burn rates.

The service level objective: 99% of answers are good over 30 days. A bad
answer is an HTTP error OR an answer that came back with HTTP 200 and
failed the online checks (schema invalid, an empty answer, a refusal on a
question the eval set says must be answered). The error budget is the 1%
that may be bad, and the burn rate of a window is its bad rate divided by
that 1%: a burn rate of 1 spends the budget in exactly 30 days.

The alert rules are the multiwindow, multi-burn-rate rules of Google's SRE
workbook (chapter 5, Alerting on SLOs): page when the 1 h AND the 5 min
burn rates are both above 14.4, or the 6 h AND 30 min rates are above 6;
open a ticket when the 3 day AND 6 h rates are above 1.

Four simulated days of traffic, 20 requests a minute. Whether a request is
bad is decided by a hash of its minute and number, so both language tracks
see the same traffic. Two regressions are injected (EXAMPLE data):

A. at day 1 06:00 a new release starts refusing one kind of question:
   30% of answers are bad, every one of them with HTTP 200;
B. at day 2 00:00 a slow, mild regression: 2.5% more answers are bad.

A third monitor that only counts HTTP errors watches the same traffic.
The TypeScript twin, regression_monitor.ts, prints the same.
"""

from __future__ import annotations

SLO_BUDGET = 0.01  # 1% of answers may be bad
PER_MINUTE = 20
MINUTES = 4 * 24 * 60
RULES = (
    ("page", 60, 5, 14.4),
    ("page", 360, 30, 6.0),
    ("ticket", 4320, 360, 1.0),
)


def fnv1a(text: str) -> int:
    h = 2166136261
    for ch in text.encode("utf-8"):
        h = ((h ^ ch) * 16777619) & 0xFFFFFFFF
    return h


def clock(minute: int) -> str:
    day, rest = divmod(minute, 1440)
    return f"day {day} {rest // 60:02d}:{rest % 60:02d}"


def traffic(extra_bad: list[tuple[int, int, int]]) -> tuple[list[int], list[int]]:
    """Per minute: (all bad answers, HTTP errors only). extra_bad is (start, end, per 10,000)."""
    bad: list[int] = []
    http: list[int] = []
    for m in range(MINUTES):
        quality = 20 + sum(rate for start, end, rate in extra_bad if start <= m < end)
        b = h = 0
        for r in range(PER_MINUTE):
            x = fnv1a(f"{m}-{r}") % 10000
            if x < 10:  # 0.1% transport errors, always
                b += 1
                h += 1
            elif x < 10 + quality:  # HTTP 200, failed the online checks
                b += 1
        bad.append(b)
        http.append(h)
    return bad, http


def monitor(name: str, bad: list[int], start_of_trouble: list[int]) -> None:
    prefix = [0]
    for b in bad:
        prefix.append(prefix[-1] + b)

    def burn(end: int, window: int) -> float:
        begin = max(0, end - window)
        return (prefix[end] - prefix[begin]) / ((end - begin) * PER_MINUTE) / SLO_BUDGET

    print(f"-- {name}")
    for severity, long_w, short_w, threshold in RULES:
        fired_at = None
        for end in range(long_w, MINUTES + 1):
            if burn(end, long_w) > threshold and burn(end, short_w) > threshold:
                fired_at = end
                break
        label = f"{severity} ({long_w // 60}h/{short_w}m > {threshold:g})" if long_w < 1440 else f"{severity} (3d/6h > {threshold:g})"
        if fired_at is None:
            print(f"  {label:<26} never fired")
            continue
        began = max((s for s in start_of_trouble if s < fired_at), default=None)
        after = f", {fired_at - began} min after the regression began" if began is not None else ""
        if fired_at == long_w:
            after = ", the first minute with a full window"
        print(f"  {label:<26} fired at {clock(fired_at)}{after}")
    print(f"  burn rate over the last 6 h of the run: {burn(MINUTES, 360):.2f}")


def main() -> None:
    print("=== Chapter 35: burn-rate alerts on a model regression (EXAMPLE traffic) ===")
    a_start, a_end = 1440 + 360, 1440 + 360 + 180
    b_start = 2 * 1440
    print(f"regression A: {clock(a_start)} to {clock(a_end)}, 30% of answers bad, all HTTP 200")
    print(f"regression B: from {clock(b_start)}, 2.5% more answers bad")
    bad, http = traffic([(a_start, a_end, 3000), (b_start, MINUTES, 250)])
    total = sum(bad)
    print(f"requests: {MINUTES * PER_MINUTE}; bad: {total}; HTTP errors: {sum(http)}")
    monitor("all bad answers (errors and failed online checks)", bad, [a_start, b_start])
    monitor("HTTP errors only", http, [a_start, b_start])


if __name__ == "__main__":
    main()
