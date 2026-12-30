import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  approvalBlocks,
  onEvent,
  onInteraction,
  verifySlack,
} from "./channel_adapter.ts";
import { resumeAfter } from "./stream_server.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 37 examples: agent front ends and channels", () => {
  for (const name of ["stream_server", "channel_adapter"]) {
    it(`${name} matches its recording and the Python track`, () => {
      const expected = readFileSync(
        new URL(`${name}.txt`, import.meta.url),
        "utf8",
      );
      expect(run([`examples/37/${name}.ts`])).toBe(expected);
      expect(expected).toBe(
        readFileSync(
          new URL(`../../../py/examples/37/${name}.txt`, import.meta.url),
          "utf8",
        ),
      );
    });
  }

  it("checks the Slack signature and the five-minute window", () => {
    const sig = `v0=${createHmac("sha256", "s3cret").update("v0:1000:a=1").digest("hex")}`;
    expect(verifySlack("s3cret", "1000", "a=1", sig, 1010)).toBe("valid");
    expect(verifySlack("s3cret", "1000", "a=2", sig, 1010)).toBe(
      "bad signature",
    );
    expect(verifySlack("s3cret", "1000", "a=1", sig, 1000 + 301)).toMatch(
      /^stale/,
    );
    // Headers from a stranger: refused, not an exception.
    expect(
      verifySlack("s3cret", "1000", "a=1", `v0=${"é".repeat(64)}`, 1010),
    ).toBe("bad signature");
    for (const bad of ["", "soon", "1e3", "-1000", "9".repeat(5000)])
      expect(verifySlack("s3cret", bad, "a=1", sig, 1010)).toBe(
        "bad timestamp",
      );
  });

  it("reads a bad Last-Event-ID as: from the start", () => {
    for (const id of [5, 15]) expect(resumeAfter(String(id), 15)).toBe(id);
    for (const bad of [undefined, "", "0", "abc", "-1", "1.5", "16"])
      expect(resumeAfter(bad, 15)).toBe(0);
  });

  it("drops a retried event with the same event_id", () => {
    const body = {
      event_id: "EvTEST",
      event: { channel: "C1", user: "U1", ts: "1.0", text: "<@U0BOT> hi" },
    };
    expect(onEvent({}, body).note).toBe("queued EvTEST");
    expect(onEvent({ "x-slack-retry-num": "2" }, body).note).toBe(
      "duplicate EvTEST (retry 2), dropped",
    );
  });

  it("reads a form-encoded button click and checks the approver", () => {
    const [, actions] = approvalBlocks("appr_9", "x") as [
      unknown,
      { elements: { action_id: string }[] },
    ];
    expect(actions.elements.map((e) => e.action_id)).toEqual([
      "approve",
      "deny",
    ]);
    const click = (user: string, action: string) =>
      new URLSearchParams({
        payload: JSON.stringify({
          user: { id: user },
          actions: [{ action_id: action, value: "appr_9" }],
        }),
      }).toString();
    expect(onInteraction(click("U2", "deny"), new Set(["U2"]))).toEqual({
      approvalId: "appr_9",
      decision: "denied",
      by: "U2",
    });
    expect(
      onInteraction(click("U3", "approve"), new Set(["U2"])).decision,
    ).toBe("refused: not an approver");
  });
});
