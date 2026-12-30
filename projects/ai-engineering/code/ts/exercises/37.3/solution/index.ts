/**
 * Exercise 37.3 Solution: Slack and Teams Channel Adapter
 */

export interface NormalizedChannelMessage {
  platform: "slack" | "teams";
  channelId: string;
  userId: string;
  text: string;
  threadId?: string;
}

export interface NormalizedActionClick {
  platform: "slack" | "teams";
  actionId: string;
  value: string;
  userId: string;
  channelId: string;
}

export class ChannelAdapter {
  parseSlackEvent(
    body: Record<string, unknown>,
  ): NormalizedChannelMessage | null {
    const event = body.event as Record<string, unknown> | undefined;
    // A subtype is an edit or a join; a bot_id is a bot's post, maybe this bot's own.
    if (event?.type !== "message" || event.subtype || event.bot_id) {
      return null;
    }

    return {
      platform: "slack",
      channelId: String(event.channel || ""),
      userId: String(event.user || ""),
      text: String(event.text || "").trim(),
      threadId: event.thread_ts ? String(event.thread_ts) : undefined,
    };
  }

  parseSlackAction(
    body: Record<string, unknown>,
  ): NormalizedActionClick | null {
    const actions = body.actions as Array<Record<string, unknown>> | undefined;
    const user = body.user as Record<string, unknown> | undefined;
    const channel = body.channel as Record<string, unknown> | undefined;

    if (!actions || actions.length === 0 || !user || !channel) {
      return null;
    }

    const actionId = String(actions[0].action_id || "");
    const value = String(actions[0].value || "");
    const userId = String(user.id || "");
    const channelId = String(channel.id || "");
    if (!actionId || !value || !userId || !channelId) return null;
    return { platform: "slack", actionId, value, userId, channelId };
  }

  formatSlackApprovalCard(
    channelId: string,
    promptText: string,
    callId: string,
    confirmLabel: string = "Approve",
    denyLabel: string = "Deny",
  ): Record<string, unknown> {
    return {
      channel: channelId,
      text: promptText,
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: `*Tool Approval Required:*\n${promptText}`,
          },
        },
        {
          type: "actions",
          block_id: `approval_${callId}`,
          elements: [
            {
              type: "button",
              text: { type: "plain_text", text: confirmLabel },
              style: "primary",
              action_id: "approve_tool_call",
              value: callId,
            },
            {
              type: "button",
              text: { type: "plain_text", text: denyLabel },
              style: "danger",
              action_id: "deny_tool_call",
              value: callId,
            },
          ],
        },
      ],
    };
  }

  formatTeamsAdaptiveCard(
    promptText: string,
    callId: string,
  ): Record<string, unknown> {
    return {
      type: "AdaptiveCard",
      version: "1.4",
      body: [
        {
          type: "TextBlock",
          text: "Tool Approval Request",
          weight: "Bolder",
          size: "Medium",
        },
        {
          type: "TextBlock",
          text: promptText,
          wrap: true,
        },
      ],
      actions: [
        {
          type: "Action.Submit",
          title: "Approve",
          data: { action: "approve", callId },
        },
        {
          type: "Action.Submit",
          title: "Deny",
          data: { action: "deny", callId },
        },
      ],
    };
  }
}
