"""Chapter 37: the server side of a Slack channel for an agent.

    python examples/37/channel_adapter.py

Verify that a request came from Slack, acknowledge at once and do the work
later, drop Slack's retries of the same event, turn a message into a
channel-neutral turn, and ask for an approval with buttons. The signature check
is run on Slack's own documented example request, so the first line of output
can be compared with Slack's documentation. Nothing is sent to Slack.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import urllib.parse
from typing import Any


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region verify
def verify_slack(secret: str, timestamp: str, raw_body: str, signature: str, now_seconds: int) -> str:
    """Slack's request signing: HMAC-SHA256 over "v0:{timestamp}:{raw body}"."""
    if not re.fullmatch(r"[0-9]{1,12}", timestamp):
        return "bad timestamp"
    if abs(now_seconds - int(timestamp)) > 60 * 5:
        return "stale: older than five minutes, possibly a replay"
    digest = hmac.new(secret.encode(), f"v0:{timestamp}:{raw_body}".encode(), hashlib.sha256).hexdigest()
    return "valid" if hmac.compare_digest(f"v0={digest}".encode(), signature.encode()) else "bad signature"
# endregion verify


# region events
seen_events: set[str] = set()
queue: list[dict[str, Any]] = []


def on_event(headers: dict[str, str], body: dict[str, Any]) -> dict[str, Any]:
    """Answer within Slack's three seconds: decide, enqueue, return. No model call here."""
    retry = headers.get("x-slack-retry-num")
    if body["event_id"] in seen_events:
        return {"status": 200, "note": f"duplicate {body['event_id']} (retry {retry}), dropped"}
    seen_events.add(body["event_id"])
    e: dict[str, str] = body["event"]
    # A channel-neutral turn: the agent never sees Slack's shapes.
    turn = {"channel": "slack", "conversation": f"{e['channel']}:{e.get('thread_ts', e['ts'])}", "user": e["user"],
            "text": re.sub(r"<@[A-Z0-9]+>\s*", "", e["text"]).strip()}
    queue.append({"event_id": body["event_id"], "turn": turn})
    return {"status": 200, "note": f"queued {body['event_id']}"}
# endregion events


# region approval
def approval_blocks(approval_id: str, summary: str) -> list[dict[str, Any]]:
    """An approval card: Block Kit with one primary and one danger button."""
    return [
        {"type": "section", "text": {"type": "mrkdwn", "text": f"*Approval needed*\n{summary}"}},
        {"type": "actions", "elements": [
            {"type": "button", "text": {"type": "plain_text", "text": "Approve"}, "style": "primary",
             "action_id": "approve", "value": approval_id},
            {"type": "button", "text": {"type": "plain_text", "text": "Deny"}, "style": "danger",
             "action_id": "deny", "value": approval_id},
        ]},
    ]


def on_interaction(raw_body: str, allowed_approvers: set[str]) -> dict[str, Any]:
    """A button click arrives form-encoded, with the JSON in a payload field."""
    payload: dict[str, Any] = json.loads(urllib.parse.parse_qs(raw_body).get("payload", ["{}"])[0])
    actions: list[dict[str, Any]] = payload.get("actions") or [{}]
    action = actions[0]
    user: str | None = payload.get("user", {}).get("id")
    if user not in allowed_approvers:
        return {"approvalId": action.get("value"), "decision": "refused: not an approver"}
    return {"approvalId": action.get("value"),
            "decision": "approved" if action.get("action_id") == "approve" else "denied", "by": user}
# endregion approval


def main() -> None:
    print("== 1. is it really Slack? (Slack's documented example request)")
    secret = "8f742231b10e8888abcd99yyyzzz85a5"
    ts = "1531420618"
    body = ("token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar"
            "&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com"
            "%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c")
    documented = "v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503"
    print(f"documented signature, 10 s later:   {verify_slack(secret, ts, body, documented, 1531420628)}")
    print(f"body with one character changed:    {verify_slack(secret, ts, body.replace('foobar', 'foobaz'), documented, 1531420628)}")
    print(f"same request replayed 10 min later: {verify_slack(secret, ts, body, documented, 1531421218)}")

    print("\n== 2. acknowledge first, then work; Slack retries if you are slow")
    event: dict[str, Any] = {"event_id": "Ev08KESTREL1", "event": {"type": "app_mention", "channel": "C0SUPPORT", "user": "U0FIN01",
                                                  "ts": "1767000000.000100", "text": "<@U0LORE> refund KS-2026-0412 please"}}
    print(on_event({}, event)["note"])
    print(on_event({"x-slack-retry-num": "1", "x-slack-retry-reason": "http_timeout"}, event)["note"])
    print(f"queue: {dumps([q['turn'] for q in queue])}")

    print("\n== 3. ask a person, in the thread, with buttons")
    blocks = approval_blocks("appr_1", "Refund EUR 1,284.48 on KS-2026-0412 to the original card")
    print(dumps(blocks[1]))

    def click(user: str, action_id: str) -> str:
        return urllib.parse.urlencode({"payload": dumps({"type": "block_actions", "user": {"id": user},
                                                          "actions": [{"action_id": action_id, "value": "appr_1"}]})})

    approvers = {"U0FINLEAD"}
    print(f"click by the requester:   {dumps(on_interaction(click('U0FIN01', 'approve'), approvers))}")
    print(f"click by the finance lead: {dumps(on_interaction(click('U0FINLEAD', 'approve'), approvers))}")


if __name__ == "__main__":
    main()
