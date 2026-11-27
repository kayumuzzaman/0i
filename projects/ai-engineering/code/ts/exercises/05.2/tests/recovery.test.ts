import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { recover } = await load<typeof Solution>("index");
const good = '{"answer":"Keep sources.","sources":["doc-7"]}';

it("accepts validated complete data with one call", async () => {
  const complete = vi.fn(async () => ({ text: good, reason: "stop" }));
  expect(await recover(complete, 32, 128)).toEqual({
    answer: "Keep sources.",
    sources: ["doc-7"],
  });
  expect(complete.mock.calls).toHaveLength(1);
});
it("replaces a partial document and caps the doubled budget", async () => {
  const complete = vi
    .fn<(n: number) => Promise<Solution.Completion>>()
    .mockResolvedValueOnce({
      text: '{"answer":"Wrong prefix',
      reason: "length",
    })
    .mockResolvedValueOnce({ text: good, reason: "stop" });
  expect((await recover(complete, 40, 60)).answer).toBe("Keep sources.");
  expect(complete.mock.calls).toEqual([[40], [60]]);
});
it("does not trust parseable JSON marked length; never retries indefinitely", async () => {
  const complete = vi.fn(async () => ({ text: good, reason: "length" }));
  await expect(recover(complete, 32, 128)).rejects.toThrow("truncated");
  expect(complete.mock.calls).toHaveLength(2);
  complete.mockClear();
  await expect(recover(complete, 32, 32)).rejects.toThrow(/truncated/);
  expect(complete.mock.calls).toHaveLength(1);
});
it("does not turn refusal, tool calls, unknown stops, or transport failures into retries", async () => {
  for (const reason of [
    "refusal",
    "content_filter",
    "tool_calls",
    "unknown",
    "",
  ]) {
    const complete = vi.fn(async () => ({ text: good, reason }));
    await expect(recover(complete, 32, 64)).rejects.toThrow(Error);
    expect(complete.mock.calls).toHaveLength(1);
  }
  const failed = vi.fn(async () => {
    throw new Error("transport");
  });
  await expect(recover(failed, 32, 64)).rejects.toThrow("transport");
  expect(failed.mock.calls).toHaveLength(1);
});
it("rejects malformed or schema-invalid complete output without repairing it", async () => {
  for (const text of [
    '{"answer":',
    "null",
    "[]",
    '{"answer":"ok"}',
    '{"answer":" ","sources":["a"]}',
    '{"answer":"ok","sources":[]}',
    '{"answer":"ok","sources":[7]}',
    '{"answer":"ok","sources":[" "]}',
    '{"answer":"ok","sources":["a"],"extra":true}',
  ]) {
    const complete = vi.fn(async () => ({ text, reason: "stop" }));
    await expect(recover(complete, 32, 64)).rejects.toThrow(Error);
    expect(complete.mock.calls).toHaveLength(1);
  }
});
it("checks budgets before calling", async () => {
  const complete = vi.fn(async () => ({ text: good, reason: "stop" }));
  for (const [initial, ceiling] of [
    [0, 64],
    [65, 64],
    [1.5, 64],
    [1, Infinity],
  ]) {
    await expect(recover(complete, initial, ceiling)).rejects.toThrow(Error);
  }
  expect(complete).not.toHaveBeenCalled();
});
