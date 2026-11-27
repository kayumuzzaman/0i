import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as ex37 from "./agent_frontend.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

describe("Chapter 37 Example: Agent Front Ends & Channels", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("agent_frontend.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/37/agent_frontend.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/37/agent_frontend.txt", import.meta.url),
        "utf8",
      ),
    );
  });
  it("buffers stream events and returns events after cursor", () => {
    const buffer = new ex37.AgentStreamBuffer();
    const e1 = buffer.emit("text-delta", { text: "Hello" });
    const e2 = buffer.emit("tool-call", { name: "search", args: {} });
    const e3 = buffer.emit("finish", { reason: "stop" });

    expect(e1.id).toBe(1);
    expect(e2.id).toBe(2);
    expect(e3.id).toBe(3);

    const replayed = buffer.getEventsSince(1);
    expect(replayed).toHaveLength(2);
    expect(replayed[0].id).toBe(2);
    expect(replayed[1].id).toBe(3);
  });

  it("formats SSE string protocol accurately", () => {
    const sse = ex37.formatSse({
      id: 5,
      type: "text-delta",
      payload: { text: "world" },
    });
    expect(sse).toBe('id: 5\nevent: text-delta\ndata: {"text":"world"}\n\n');
  });

  it("adapts Slack webhook payload to normalized channel turn", () => {
    const adapted = ex37.adaptSlackMessage({
      channel_id: "C_DEV",
      user_id: "U_ADMIN",
      text: "  deploy to staging  ",
    });
    expect(adapted.channel).toBe("C_DEV");
    expect(adapted.user).toBe("U_ADMIN");
    expect(adapted.text).toBe("deploy to staging");
  });
});
