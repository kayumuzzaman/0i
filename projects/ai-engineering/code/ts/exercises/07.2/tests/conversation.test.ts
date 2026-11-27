import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { Conversation } = await load<typeof Solution>("index");

function reply(id: string, ...texts: string[]) {
  return {
    id,
    status: "completed",
    output: [
      { type: "reasoning", id: "rs_1", summary: [] },
      {
        type: "message",
        role: "assistant",
        content: texts.map((text) => ({ type: "output_text", text })),
      },
    ],
  };
}

it("the first turn stores the response and sends no previous ID", async () => {
  const post = vi.fn(async () => reply("resp_1", "Hello!"));
  const chat = new Conversation(post, "gpt-6.2-astra", "Be brief.");
  expect(await chat.send("Hi")).toBe("Hello!");
  expect(post).toHaveBeenCalledExactlyOnceWith({
    model: "gpt-6.2-astra",
    input: "Hi",
    store: true,
    instructions: "Be brief.",
  });
  expect(chat.responseId).toBe("resp_1");
});

it("later turns chain with previous_response_id and resend the instructions", async () => {
  const post = vi
    .fn()
    .mockResolvedValueOnce(reply("resp_1", "Hello!"))
    .mockResolvedValueOnce(reply("resp_2", "Pin it."));
  const chat = new Conversation(post, "gpt-6.2-astra", "Be brief.");
  await chat.send("Hi");
  expect(await chat.send("Why pin a model?")).toBe("Pin it.");
  expect(post.mock.calls[1]?.[0]).toEqual({
    model: "gpt-6.2-astra",
    input: "Why pin a model?",
    store: true,
    instructions: "Be brief.",
    previous_response_id: "resp_1",
  });
  expect(chat.responseId).toBe("resp_2");
});

it("leaves instructions out when there are none", async () => {
  const post = vi.fn(async () => reply("resp_1", "Hello!"));
  await new Conversation(post, "m").send("Hi");
  expect(post.mock.calls[0]).toEqual([
    { model: "m", input: "Hi", store: true },
  ]);
});

it("joins every output_text part of message items and skips reasoning", async () => {
  const post = vi.fn(async () => reply("resp_1", "Pin ", "the ID."));
  expect(await new Conversation(post, "m").send("Hi")).toBe("Pin the ID.");
});

it("rejects blank input without calling the API", async () => {
  const post = vi.fn(async () => reply("resp_1", "x"));
  const chat = new Conversation(post, "m");
  await expect(chat.send("   ")).rejects.toThrow(Error);
  expect(post).not.toHaveBeenCalled();
});

it("an unfinished response is an error naming its status, and the chain stays put", async () => {
  const post = vi
    .fn()
    .mockResolvedValueOnce(reply("resp_1", "Hello!"))
    .mockResolvedValueOnce({ ...reply("resp_2", "Pin"), status: "incomplete" });
  const chat = new Conversation(post, "m");
  await chat.send("Hi");
  await expect(chat.send("More")).rejects.toThrow("incomplete");
  expect(chat.responseId).toBe("resp_1");
});

it("a response without an ID is an error", async () => {
  const post = vi.fn(async () => ({ status: "completed", output: [] }));
  await expect(new Conversation(post, "m").send("Hi")).rejects.toThrow(Error);
});

it("reset starts a new chain", async () => {
  const post = vi.fn(async (_body: Record<string, unknown>) =>
    reply("resp_1", "Hello!"),
  );
  const chat = new Conversation(post, "m");
  await chat.send("Hi");
  chat.reset();
  expect(chat.responseId).toBeUndefined();
  await chat.send("Hi again");
  expect(post.mock.calls[1]?.[0]).not.toHaveProperty("previous_response_id");
});

it("an API error propagates unchanged and is not retried", async () => {
  const failure = new Error("HTTP 429");
  const post = vi.fn(async () => {
    throw failure;
  });
  await expect(new Conversation(post, "m").send("Hi")).rejects.toBe(failure);
  expect(post).toHaveBeenCalledTimes(1);
});
