from datetime import UTC, datetime
from typing import Any
from unittest.mock import Mock

import pytest

from bookrun.target import load

target = load("index")
server_delay_ms, with_retry = target.server_delay_ms, target.with_retry

NOW = datetime(2026, 11, 19, 12, 0, 0, tzinfo=UTC).timestamp() * 1000
OK: dict[str, Any] = {"status": 200, "headers": {}}


def busy(headers: dict[str, str] | None = None, status: int = 503) -> dict[str, Any]:
    return {"status": status, "headers": headers or {}}


def setup(replies: list[dict[str, Any]], **overrides: Any) -> tuple[Mock, Mock, dict[str, Any]]:
    call = Mock(side_effect=replies)
    sleep = Mock()
    options: dict[str, Any] = {
        "max_attempts": 5,
        "base_delay_ms": 100,
        "max_delay_ms": 300,
        "sleep": sleep,
        "now": lambda: NOW,
        "random": lambda: 0.5,
        **overrides,
    }
    return call, sleep, options


def delays(sleep: Mock) -> list[float]:
    return [c.args[0] for c in sleep.call_args_list]


def test_returns_at_once_on_success() -> None:
    call, sleep, options = setup([OK])
    assert with_retry(call, **options) is OK
    assert call.call_count == 1
    sleep.assert_not_called()


def test_exponential_full_jitter_capped() -> None:
    call, sleep, options = setup([busy(), busy(status=500), busy(status=529), OK])
    assert with_retry(call, **options) is OK
    assert delays(sleep) == [50, 100, 150]


@pytest.mark.parametrize("status", [400, 401, 404, 201])
def test_other_statuses_are_returned_without_retry(status: int) -> None:
    call, sleep, options = setup([busy(status=status)])
    assert with_retry(call, **options)["status"] == status
    assert call.call_count == 1
    sleep.assert_not_called()


def test_honours_retry_after_seconds() -> None:
    call, sleep, options = setup([busy({"retry-after": "0.25"}, 429), OK])
    with_retry(call, **options)
    assert delays(sleep) == [250]
    assert server_delay_ms({"retry-after": "2"}, NOW) == 2000


def test_openai_reset_durations() -> None:
    both = {"x-ratelimit-reset-requests": "1s", "x-ratelimit-reset-tokens": "6m0s"}
    assert server_delay_ms(both, NOW) == 360000
    assert server_delay_ms({"x-ratelimit-reset-tokens": "250ms"}, NOW) == 250
    assert server_delay_ms({"x-ratelimit-reset-requests": "1m30.5s"}, NOW) == 90500
    assert server_delay_ms({"x-ratelimit-reset-requests": "1h2m3s"}, NOW) == 3723000


def test_claude_rfc3339_reset_times() -> None:
    assert server_delay_ms({"anthropic-ratelimit-tokens-reset": "2026-11-19T12:00:05Z"}, NOW) == 5000
    several = {
        "anthropic-ratelimit-requests-reset": "2026-11-19T12:00:01Z",
        "anthropic-ratelimit-input-tokens-reset": "2026-11-19T12:00:03.5Z",
    }
    assert server_delay_ms(several, NOW) == 3500
    assert server_delay_ms({"anthropic-ratelimit-tokens-reset": "2026-11-19T11:59:00Z"}, NOW) == 0


def test_precedence_and_invalid_values() -> None:
    assert server_delay_ms({"retry-after": "1", "x-ratelimit-reset-tokens": "9s"}, NOW) == 1000
    assert server_delay_ms({"retry-after": "soon", "x-ratelimit-reset-tokens": "9s"}, NOW) == 9000
    assert server_delay_ms({"x-ratelimit-reset-tokens": "nine"}, NOW) is None
    assert server_delay_ms({"anthropic-ratelimit-tokens-reset": "later"}, NOW) is None
    assert server_delay_ms({}, NOW) is None


def test_falls_back_to_backoff_without_a_usable_delay() -> None:
    call, sleep, options = setup([busy({"retry-after": "soon"}), OK])
    with_retry(call, **options)
    assert delays(sleep) == [50]


def test_refuses_a_server_delay_longer_than_the_maximum() -> None:
    call, sleep, options = setup([busy({"retry-after": "60"}, 429), OK])
    with pytest.raises(RuntimeError, match="too long"):
        with_retry(call, **options)
    sleep.assert_not_called()
    assert call.call_count == 1


def test_gives_up_after_max_attempts() -> None:
    call, sleep, options = setup([busy(), busy(), busy(), OK], max_attempts=3)
    with pytest.raises(RuntimeError, match="gave up after 3 attempts"):
        with_retry(call, **options)
    assert call.call_count == 3
    assert sleep.call_count == 2


def test_an_exception_from_the_call_propagates() -> None:
    failure = OSError("socket closed")
    call, _, options = setup([])
    call.side_effect = failure
    with pytest.raises(OSError) as error:
        with_retry(call, **options)
    assert error.value is failure
    assert call.call_count == 1


@pytest.mark.parametrize(
    "bad",
    [{"max_attempts": 0}, {"max_attempts": 1.5}, {"base_delay_ms": -1}, {"max_delay_ms": float("inf")}],
)
def test_rejects_invalid_options_before_calling(bad: dict[str, Any]) -> None:
    call, _, options = setup([OK], **bad)
    with pytest.raises(ValueError):
        with_retry(call, **options)
    call.assert_not_called()
