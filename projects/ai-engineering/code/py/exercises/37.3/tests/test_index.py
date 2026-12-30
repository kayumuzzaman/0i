"""Tests for Exercise 37.3: Slack and Teams Channel Adapter."""

from __future__ import annotations

from typing import Any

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


def test_drops_the_bots_own_messages_and_edits() -> None:
    adapter = ex_mod.ChannelAdapter()
    plain = {"type": "message", "channel": "C_OPS", "user": "U_DEV", "text": "hi"}
    assert adapter.parse_slack_event({"event": plain}) is not None
    for extra in ({"subtype": "bot_message"}, {"subtype": "message_changed"}, {"bot_id": "B_LORE"}):
        assert adapter.parse_slack_event({"event": {**plain, **extra}}) is None, extra
    assert adapter.parse_slack_event({"event": {**plain, "type": "reaction_added"}}) is None
    assert adapter.parse_slack_event({}) is None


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


def test_a_click_with_a_missing_part_is_none() -> None:
    adapter = ex_mod.ChannelAdapter()
    button = {"action_id": "approve_tool_call", "value": "call_999"}
    whole = {"user": {"id": "U_LEAD"}, "channel": {"id": "C_OPS"}, "actions": [button]}
    assert adapter.parse_slack_action(whole) is not None
    parts: list[dict[str, Any]] = [
        {"user": {}},
        {"channel": {}},
        {"actions": []},
        {"actions": [{"value": "call_999"}]},
        {"actions": [{"action_id": "approve_tool_call"}]},
    ]
    for part in parts:
        assert adapter.parse_slack_action({**whole, **part}) is None, part


def test_formats_slack_and_teams_cards() -> None:
    adapter = ex_mod.ChannelAdapter()

    slack_card = adapter.format_slack_approval_card(
        "C_OPS",
        "Allow drop_database on staging?",
        "call_123",
    )
    assert slack_card["channel"] == "C_OPS"
    buttons = slack_card["blocks"][1]["elements"]
    assert [b["value"] for b in buttons] == ["call_123", "call_123"]

    teams_card = adapter.format_teams_adaptive_card(
        "Allow drop_database on staging?",
        "call_123",
    )
    assert teams_card["type"] == "AdaptiveCard"
    assert [a["data"]["callId"] for a in teams_card["actions"]] == ["call_123", "call_123"]
