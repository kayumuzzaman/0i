import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { serverDelayMs, withRetry } = await load<typeof Solution>("index");

const NOW = Date.parse("2026-11-19T12:00:00Z");
const ok = { status: 200, headers: {} };
const busy = (headers: Record<string, string> = {}) => ({
  status: 503,
  headers,
});

function setup(replies: { status: number; headers: Record<string, string> }[]) {
  const call = vi.fn();
  for (const reply of replies) call.mockResolvedValueOnce(reply);
  const sleep = vi.fn(async (_ms: number) => {});
  const options = {
    maxAttempts: 5,
    baseDelayMs: 100,
    maxDelayMs: 300,
    sleep,
    now: () => NOW,
    random: () => 0.5,
  };
  return { call, sleep, options };
}

it("returns at once when the first call succeeds", async () => {
  const { call, sleep, options } = setup([ok]);
  expect(await withRetry(call, options)).toBe(ok);
  expect(call).toHaveBeenCalledTimes(1);
  expect(sleep).not.toHaveBeenCalled();
});

it("backs off exponentially with full jitter, capped at maxDelayMs", async () => {
  const { call, sleep, options } = setup([
    busy(),
    { status: 500, headers: {} },
    { status: 529, headers: {} },
    ok,
  ]);
  expect(await withRetry(call, options)).toBe(ok);
  // 0.5 * min(300, 100), 0.5 * min(300, 200), 0.5 * min(300, 400)
  expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([50, 100, 150]);
});

it("returns other statuses, including client errors, without retrying", async () => {
  for (const status of [400, 401, 404, 201]) {
    const { call, sleep, options } = setup([{ status, headers: {} }]);
    expect((await withRetry(call, options)).status).toBe(status);
    expect(call).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  }
});

it("honours retry-after in seconds exactly", async () => {
  const { call, sleep, options } = setup([
    { status: 429, headers: { "retry-after": "0.25" } },
    ok,
  ]);
  await withRetry(call, options);
  expect(sleep).toHaveBeenCalledExactlyOnceWith(250);
  expect(serverDelayMs({ "retry-after": "2" }, NOW)).toBe(2000);
});

it("reads OpenAI reset durations and takes the larger", () => {
  expect(
    serverDelayMs(
      {
        "x-ratelimit-reset-requests": "1s",
        "x-ratelimit-reset-tokens": "6m0s",
      },
      NOW,
    ),
  ).toBe(360000);
  expect(serverDelayMs({ "x-ratelimit-reset-tokens": "250ms" }, NOW)).toBe(250);
  expect(serverDelayMs({ "x-ratelimit-reset-requests": "1m30.5s" }, NOW)).toBe(
    90500,
  );
  expect(serverDelayMs({ "x-ratelimit-reset-requests": "1h2m3s" }, NOW)).toBe(
    3723000,
  );
});

it("reads Claude RFC 3339 reset times relative to now", () => {
  expect(
    serverDelayMs(
      { "anthropic-ratelimit-tokens-reset": "2026-11-19T12:00:05Z" },
      NOW,
    ),
  ).toBe(5000);
  expect(
    serverDelayMs(
      {
        "anthropic-ratelimit-requests-reset": "2026-11-19T12:00:01Z",
        "anthropic-ratelimit-input-tokens-reset": "2026-11-19T12:00:03.5Z",
      },
      NOW,
    ),
  ).toBe(3500);
  expect(
    serverDelayMs(
      { "anthropic-ratelimit-tokens-reset": "2026-11-19T11:59:00Z" },
      NOW,
    ),
  ).toBe(0);
});

it("retry-after wins over reset headers; invalid values are ignored", () => {
  expect(
    serverDelayMs(
      { "retry-after": "1", "x-ratelimit-reset-tokens": "9s" },
      NOW,
    ),
  ).toBe(1000);
  expect(
    serverDelayMs(
      { "retry-after": "soon", "x-ratelimit-reset-tokens": "9s" },
      NOW,
    ),
  ).toBe(9000);
  expect(
    serverDelayMs({ "x-ratelimit-reset-tokens": "nine" }, NOW),
  ).toBeUndefined();
  expect(
    serverDelayMs({ "anthropic-ratelimit-tokens-reset": "later" }, NOW),
  ).toBeUndefined();
  expect(serverDelayMs({}, NOW)).toBeUndefined();
});

it("falls back to backoff when the server gives no usable delay", async () => {
  const { call, sleep, options } = setup([busy({ "retry-after": "soon" }), ok]);
  await withRetry(call, options);
  expect(sleep).toHaveBeenCalledExactlyOnceWith(50);
});

it("refuses a server delay longer than maxDelayMs without sleeping", async () => {
  const { call, sleep, options } = setup([
    { status: 429, headers: { "retry-after": "60" } },
    ok,
  ]);
  await expect(withRetry(call, options)).rejects.toThrow("too long");
  expect(sleep).not.toHaveBeenCalled();
  expect(call).toHaveBeenCalledTimes(1);
});

it("gives up after maxAttempts calls", async () => {
  const { call, sleep, options } = setup([busy(), busy(), busy(), ok]);
  await expect(withRetry(call, { ...options, maxAttempts: 3 })).rejects.toThrow(
    "gave up after 3 attempts",
  );
  expect(call).toHaveBeenCalledTimes(3);
  expect(sleep).toHaveBeenCalledTimes(2);
});

it("an exception from the call propagates and is not retried", async () => {
  const failure = new Error("socket closed");
  const call = vi.fn(async () => {
    throw failure;
  });
  const { options } = setup([]);
  await expect(withRetry(call, options)).rejects.toBe(failure);
  expect(call).toHaveBeenCalledTimes(1);
});

it("rejects invalid options before the first call", async () => {
  for (const bad of [
    { maxAttempts: 0 },
    { maxAttempts: 1.5 },
    { baseDelayMs: -1 },
    { maxDelayMs: Infinity },
  ]) {
    const { call, options } = setup([ok]);
    await expect(withRetry(call, { ...options, ...bad })).rejects.toThrow(
      Error,
    );
    expect(call).not.toHaveBeenCalled();
  }
});
