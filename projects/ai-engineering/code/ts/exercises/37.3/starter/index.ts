/**
 * Exercise 37.3 Starter: Slack and Teams Channel Adapter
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
    _body: Record<string, unknown>,
  ): NormalizedChannelMessage | null {
    // TODO: Extract message channel, user, text, thread; null for an event that is not a plain message from a person
    return null;
  }

  parseSlackAction(
    _body: Record<string, unknown>,
  ): NormalizedActionClick | null {
    // TODO: Extract interactive button click actionId, value, user, channel; null if one is missing
    return null;
  }

  formatSlackApprovalCard(
    _channelId: string,
    _promptText: string,
    _callId: string,
    _confirmLabel: string = "Approve",
    _denyLabel: string = "Deny",
  ): Record<string, unknown> {
    // TODO: Return Slack Block Kit approval payload
    return {};
  }

  formatTeamsAdaptiveCard(
    _promptText: string,
    _callId: string,
  ): Record<string, unknown> {
    // TODO: Return Teams AdaptiveCard payload
    return {};
  }
}
