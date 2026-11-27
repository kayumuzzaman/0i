"""Tests for Exercise 37.3: Slack and Teams Channel Adapter."""

from __future__ import annotations

from bookrun.target import load

ex_mod = load("index")


def test_parses_inbound_slack_message() -> None:
    adapter = ex_mod.ChannelAdapter()
    raw_slack = {
        "event": {
            "type": "message",
            "channel": "C_OPS",
            "user": "U_DEV",
            "text": "  restart worker pool  ",
            "thread_ts": "1700000000.1234",
        }
    }

    parsed = adapter.parse_slack_event(raw_slack)
    assert parsed is not None
    assert parsed.platform == "slack"
    assert parsed.channel_id == "C_OPS"
    assert parsed.user_id == "U_DEV"
    assert parsed.text == "restart worker pool"
    assert parsed.thread_id == "1700000000.1234"


def test_parses_interactive_slack_action() -> None:
    adapter = ex_mod.ChannelAdapter()
    raw_action = {
        "user": {"id": "U_LEAD"},
        "channel": {"id": "C_OPS"},
        "actions": [
            {
                "action_id": "approve_tool_call",
                "value": "call_999",
            }
        ],
    }

    action = adapter.parse_slack_action(raw_action)
    assert action is not None
    assert action.action_id == "approve_tool_call"
    assert action.value == "call_999"
    assert action.user_id == "U_LEAD"


def test_formats_slack_and_teams_cards() -> None:
    adapter = ex_mod.ChannelAdapter()

    slack_card = adapter.format_slack_approval_card(
        "C_OPS",
        "Allow drop_database on staging?",
        "call_123",
    )
    assert slack_card["channel"] == "C_OPS"
    assert isinstance(slack_card["blocks"], list)

    teams_card = adapter.format_teams_adaptive_card(
        "Allow drop_database on staging?",
        "call_123",
    )
    assert teams_card["type"] == "AdaptiveCard"
    assert isinstance(teams_card["actions"], list)
