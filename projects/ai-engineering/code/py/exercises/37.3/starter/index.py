"""Exercise 37.3 Starter: Slack and Teams Channel Adapter."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal


@dataclass
class NormalizedChannelMessage:
    platform: Literal["slack", "teams"]
    channel_id: str
    user_id: str
    text: str
    thread_id: str | None = None


@dataclass
class NormalizedActionClick:
    platform: Literal["slack", "teams"]
    action_id: str
    value: str
    user_id: str
    channel_id: str


class ChannelAdapter:
    def parse_slack_event(
        self, body: dict[str, Any]
    ) -> NormalizedChannelMessage | None:
        # TODO: Extract message channel, user, text, thread; None for an event that is not a plain message from a person
        return None

    def parse_slack_action(
        self, body: dict[str, Any]
    ) -> NormalizedActionClick | None:
        # TODO: Extract interactive button click action_id, value, user, channel; None if one is missing
        return None

    def format_slack_approval_card(
        self,
        channel_id: str,
        prompt_text: str,
        call_id: str,
        confirm_label: str = "Approve",
        deny_label: str = "Deny",
    ) -> dict[str, Any]:
        # TODO: Return Slack Block Kit approval payload
        return {}

    def format_teams_adaptive_card(
        self,
        prompt_text: str,
        call_id: str,
    ) -> dict[str, Any]:
        # TODO: Return Teams AdaptiveCard payload
        return {}
