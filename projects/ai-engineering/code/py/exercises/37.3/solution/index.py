"""Exercise 37.3 Solution: Slack and Teams Channel Adapter."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal, cast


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
        raw_event = body.get("event")
        if not isinstance(raw_event, dict):
            return None

        event: dict[str, Any] = cast(dict[str, Any], raw_event)
        # A subtype is an edit or a join; a bot_id is a bot's post, maybe this bot's own.
        if event.get("type") != "message" or event.get("subtype") or event.get("bot_id"):
            return None

        thread_ts = event.get("thread_ts")
        channel = str(event.get("channel", ""))
        user = str(event.get("user", ""))
        text = str(event.get("text", "")).strip()

        return NormalizedChannelMessage(
            platform="slack",
            channel_id=channel,
            user_id=user,
            text=text,
            thread_id=str(thread_ts) if thread_ts is not None else None,
        )

    def parse_slack_action(
        self, body: dict[str, Any]
    ) -> NormalizedActionClick | None:
        raw_actions_val = body.get("actions")
        raw_user = body.get("user")
        raw_channel = body.get("channel")

        if (
            not isinstance(raw_actions_val, list)
            or not raw_actions_val
            or not isinstance(raw_user, dict)
            or not isinstance(raw_channel, dict)
        ):
            return None

        raw_actions: list[object] = cast(list[object], raw_actions_val)
        action_obj = raw_actions[0]
        if not isinstance(action_obj, dict):
            return None

        action: dict[str, Any] = cast(dict[str, Any], action_obj)
        user: dict[str, Any] = cast(dict[str, Any], raw_user)
        channel: dict[str, Any] = cast(dict[str, Any], raw_channel)

        action_id = str(action.get("action_id", ""))
        value = str(action.get("value", ""))
        user_id = str(user.get("id", ""))
        channel_id = str(channel.get("id", ""))
        if not (action_id and value and user_id and channel_id):
            return None

        return NormalizedActionClick(
            platform="slack",
            action_id=action_id,
            value=value,
            user_id=user_id,
            channel_id=channel_id,
        )

    def format_slack_approval_card(
        self,
        channel_id: str,
        prompt_text: str,
        call_id: str,
        confirm_label: str = "Approve",
        deny_label: str = "Deny",
    ) -> dict[str, Any]:
        return {
            "channel": channel_id,
            "text": prompt_text,
            "blocks": [
                {
                    "type": "section",
                    "text": {
                        "type": "mrkdwn",
                        "text": f"*Tool Approval Required:*\n{prompt_text}",
                    },
                },
                {
                    "type": "actions",
                    "block_id": f"approval_{call_id}",
                    "elements": [
                        {
                            "type": "button",
                            "text": {"type": "plain_text", "text": confirm_label},
                            "style": "primary",
                            "action_id": "approve_tool_call",
                            "value": call_id,
                        },
                        {
                            "type": "button",
                            "text": {"type": "plain_text", "text": deny_label},
                            "style": "danger",
                            "action_id": "deny_tool_call",
                            "value": call_id,
                        },
                    ],
                },
            ],
        }

    def format_teams_adaptive_card(
        self,
        prompt_text: str,
        call_id: str,
    ) -> dict[str, Any]:
        return {
            "type": "AdaptiveCard",
            "version": "1.4",
            "body": [
                {
                    "type": "TextBlock",
                    "text": "Tool Approval Request",
                    "weight": "Bolder",
                    "size": "Medium",
                },
                {
                    "type": "TextBlock",
                    "text": prompt_text,
                    "wrap": True,
                },
            ],
            "actions": [
                {
                    "type": "Action.Submit",
                    "title": "Approve",
                    "data": {"action": "approve", "callId": call_id},
                },
                {
                    "type": "Action.Submit",
                    "title": "Deny",
                    "data": {"action": "deny", "callId": call_id},
                },
            ],
        }
