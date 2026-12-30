/**
 * Chapter 37: the server side of a Slack channel for an agent.
 *
 *   node examples/37/channel_adapter.ts
 *
 * Verify that a request came from Slack, acknowledge at once and do the work
 * later, drop Slack's retries of the same event, turn a message into a
 * channel-neutral turn, and ask for an approval with buttons. The signature
 * check is run on Slack's own documented example request, so the first line
 * of output can be compared with Slack's documentation. Nothing is sent to
 * Slack.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// #region verify
/** Slack's request signing: HMAC-SHA256 over "v0:{timestamp}:{raw body}". */
export function verifySlack(
  secret: string,
  timestamp: string,
  rawBody: string,
  signature: string,
  nowSeconds: number,
): string {
  if (!/^[0-9]{1,12}$/.test(timestamp)) return "bad timestamp";
  if (Math.abs(nowSeconds - Number(timestamp)) > 60 * 5)
    return "stale: older than five minutes, possibly a replay";
  const expected = Buffer.from(
    `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`,
  );
  const given = Buffer.from(signature);
  const ok =
    expected.length === given.length && timingSafeEqual(expected, given);
  return ok ? "valid" : "bad signature";
}
// #endregion verify

// #region events
const seenEvents = new Set<string>();
const queue: { eventId: string; turn: Record<string, string> }[] = [];

/** Answer within Slack's three seconds: decide, enqueue, return. No model call here. */
export function onEvent(
  headers: Record<string, string>,
  body: { event_id: string; event: Record<string, string> },
) {
  const retry = headers["x-slack-retry-num"];
  if (seenEvents.has(body.event_id))
    return {
      status: 200,
      note: `duplicate ${body.event_id} (retry ${retry}), dropped`,
    };
  seenEvents.add(body.event_id);
  const e = body.event;
  // A channel-neutral turn: the agent never sees Slack's shapes.
  const turn = {
    channel: "slack",
    conversation: `${e.channel}:${e.thread_ts ?? e.ts}`,
    user: e.user,
    text: e.text.replace(/<@[A-Z0-9]+>\s*/g, "").trim(),
  };
  queue.push({ eventId: body.event_id, turn });
  return { status: 200, note: `queued ${body.event_id}` };
}
// #endregion events

// #region approval
/** An approval card: Block Kit with one primary and one danger button. */
export function approvalBlocks(approvalId: string, summary: string) {
  return [
    {
      type: "section",
      text: { type: "mrkdwn", text: `*Approval needed*\n${summary}` },
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Approve" },
          style: "primary",
          action_id: "approve",
          value: approvalId,
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Deny" },
          style: "danger",
          action_id: "deny",
          value: approvalId,
        },
      ],
    },
  ];
}

/** A button click arrives form-encoded, with the JSON in a payload field. */
export function onInteraction(rawBody: string, allowedApprovers: Set<string>) {
  const payload = JSON.parse(
    new URLSearchParams(rawBody).get("payload") ?? "{}",
  );
  const action = payload.actions?.[0];
  if (!allowedApprovers.has(payload.user?.id))
    return { approvalId: action?.value, decision: "refused: not an approver" };
  return {
    approvalId: action?.value,
    decision: action?.action_id === "approve" ? "approved" : "denied",
    by: payload.user.id,
  };
}
// #endregion approval

function main(): void {
  console.log("== 1. is it really Slack? (Slack's documented example request)");
  const secret = "8f742231b10e8888abcd99yyyzzz85a5";
  const ts = "1531420618";
  const body =
    "token=xyzz0WbapA4vBCDEFasx0q6G&team_id=T1DC2JH3J&team_domain=testteamnow&channel_id=G8PSS9T3V&channel_name=foobar" +
    "&user_id=U2CERLKJA&user_name=roadrunner&command=%2Fwebhook-collect&text=&response_url=https%3A%2F%2Fhooks.slack.com" +
    "%2Fcommands%2FT1DC2JH3J%2F397700885554%2F96rGlfmibIGlgcZRskXaIFfN&trigger_id=398738663015.47445629121.803a0bc887a14d10d2c447fce8b6703c";
  const documented =
    "v0=a2114d57b48eac39b9ad189dd8316235a7b4a8d21a10bd27519666489c69b503";
  console.log(
    `documented signature, 10 s later:   ${verifySlack(secret, ts, body, documented, 1531420628)}`,
  );
  console.log(
    `body with one character changed:    ${verifySlack(secret, ts, body.replace("foobar", "foobaz"), documented, 1531420628)}`,
  );
  console.log(
    `same request replayed 10 min later: ${verifySlack(secret, ts, body, documented, 1531421218)}`,
  );

  console.log(
    "\n== 2. acknowledge first, then work; Slack retries if you are slow",
  );
  const event = {
    event_id: "Ev08KESTREL1",
    event: {
      type: "app_mention",
      channel: "C0SUPPORT",
      user: "U0FIN01",
      ts: "1767000000.000100",
      text: "<@U0LORE> refund KS-2026-0412 please",
    },
  };
  console.log(onEvent({}, event).note);
  console.log(
    onEvent(
      { "x-slack-retry-num": "1", "x-slack-retry-reason": "http_timeout" },
      event,
    ).note,
  );
  console.log(`queue: ${JSON.stringify(queue.map((q) => q.turn))}`);

  console.log("\n== 3. ask a person, in the thread, with buttons");
  const blocks = approvalBlocks(
    "appr_1",
    "Refund EUR 1,284.48 on KS-2026-0412 to the original card",
  );
  console.log(JSON.stringify(blocks[1]));
  const click = (user: string, actionId: string) =>
    new URLSearchParams({
      payload: JSON.stringify({
        type: "block_actions",
        user: { id: user },
        actions: [{ action_id: actionId, value: "appr_1" }],
      }),
    }).toString();
  const approvers = new Set(["U0FINLEAD"]);
  console.log(
    `click by the requester:   ${JSON.stringify(onInteraction(click("U0FIN01", "approve"), approvers))}`,
  );
  console.log(
    `click by the finance lead: ${JSON.stringify(onInteraction(click("U0FINLEAD", "approve"), approvers))}`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
