import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as ExModule from "../solution/index.ts";

const exMod = await load<typeof ExModule>("index");

describe("Exercise 37.3: Slack and Teams Channel Adapter", () => {
  it("parses inbound Slack message events", () => {
    const adapter = new exMod.ChannelAdapter();
    const rawSlack = {
      event: {
        type: "message",
        channel: "C_OPS",
        user: "U_DEV",
        text: "  restart worker pool  ",
        thread_ts: "1700000000.1234",
      },
    };

    const parsed = adapter.parseSlackEvent(rawSlack);
    expect(parsed).not.toBeNull();
    expect(parsed?.platform).toBe("slack");
    expect(parsed?.channelId).toBe("C_OPS");
    expect(parsed?.userId).toBe("U_DEV");
    expect(parsed?.text).toBe("restart worker pool");
    expect(parsed?.threadId).toBe("1700000000.1234");
  });

  it("drops the bot's own messages and edits", () => {
    const adapter = new exMod.ChannelAdapter();
    const plain = {
      type: "message",
      channel: "C_OPS",
      user: "U_DEV",
      text: "hi",
    };
    expect(adapter.parseSlackEvent({ event: plain })).not.toBeNull();
    for (const extra of [
      { subtype: "bot_message" },
      { subtype: "message_changed" },
      { bot_id: "B_LORE" },
      { type: "reaction_added" },
    ])
      expect(
        adapter.parseSlackEvent({ event: { ...plain, ...extra } }),
      ).toBeNull();
    expect(adapter.parseSlackEvent({})).toBeNull();
  });

  it("parses interactive Slack button actions", () => {
    const adapter = new exMod.ChannelAdapter();
    const rawAction = {
      user: { id: "U_LEAD" },
      channel: { id: "C_OPS" },
      actions: [
        {
          action_id: "approve_tool_call",
          value: "call_999",
        },
      ],
    };

    const action = adapter.parseSlackAction(rawAction);
    expect(action).not.toBeNull();
    expect(action?.actionId).toBe("approve_tool_call");
    expect(action?.value).toBe("call_999");
    expect(action?.userId).toBe("U_LEAD");
  });

  it("returns null for a click with a missing part", () => {
    const adapter = new exMod.ChannelAdapter();
    const whole = {
      user: { id: "U_LEAD" },
      channel: { id: "C_OPS" },
      actions: [{ action_id: "approve_tool_call", value: "call_999" }],
    };
    expect(adapter.parseSlackAction(whole)).not.toBeNull();
    for (const part of [
      { user: {} },
      { channel: {} },
      { actions: [] },
      { actions: [{ value: "call_999" }] },
      { actions: [{ action_id: "approve_tool_call" }] },
    ])
      expect(adapter.parseSlackAction({ ...whole, ...part })).toBeNull();
  });

  it("formats Slack Block Kit and Teams AdaptiveCard approval cards", () => {
    const adapter = new exMod.ChannelAdapter();

    const slackCard = adapter.formatSlackApprovalCard(
      "C_OPS",
      "Allow drop_database on staging?",
      "call_123",
    );
    expect(slackCard.channel).toBe("C_OPS");
    const [, buttons] = slackCard.blocks as [
      unknown,
      { elements: { value: string }[] },
    ];
    expect(buttons.elements.map((b) => b.value)).toEqual([
      "call_123",
      "call_123",
    ]);

    const teamsCard = adapter.formatTeamsAdaptiveCard(
      "Allow drop_database on staging?",
      "call_123",
    );
    expect(teamsCard.type).toBe("AdaptiveCard");
    const actions = teamsCard.actions as { data: { callId: string } }[];
    expect(actions.map((a) => a.data.callId)).toEqual(["call_123", "call_123"]);
  });
});
