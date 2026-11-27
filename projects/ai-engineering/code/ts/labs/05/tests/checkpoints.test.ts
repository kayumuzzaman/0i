import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import {
  complete,
  liveModel,
  PINNED_OLLAMA_MODEL,
  PROMPT,
  PROVENANCE,
} from "../complete.ts";
import type * as Solution from "../solution/index.ts";

const { summarize } = await load<typeof Solution>("index");
const request = { prompt: PROMPT, maxOutput: 64, trial: 0 };

it("checkpoint 1: counts all trials but excludes truncated, refused, blank, and unknown output", () => {
  const rows = [
    { text: "one two", reason: "stop" },
    { text: "three", reason: "stop" },
    ...["length", "refusal", "unknown"].map((reason) => ({
      text: "ignore me",
      reason,
    })),
    { text: " \n ", reason: "stop" },
  ];
  expect(summarize(rows)).toEqual({
    runs: 6,
    completed: 2,
    unique: 2,
    meanWords: 1.5,
  });
});
it("checkpoint 2: normalizes whitespace, not case, without mutating evidence", () => {
  const rows = [
    { text: " A  tip\n", reason: "stop" },
    { text: "A tip", reason: "stop" },
    { text: "a tip", reason: "stop" },
  ];
  expect(summarize(rows)).toEqual({
    runs: 3,
    completed: 3,
    unique: 2,
    meanWords: 2,
  });
  expect(rows[0].text).toBe(" A  tip\n");
});
it("checkpoint 3: no successes is not division by zero; empty experiment is invalid", () => {
  expect(summarize([{ text: "partial", reason: "length" }])).toEqual({
    runs: 1,
    completed: 0,
    unique: 0,
    meanWords: 0,
  });
  expect(() => summarize([])).toThrow(Error);
});
it("offline is explicit synthetic evidence and ignores ambient credentials", async () => {
  const network = vi.fn(async () => {
    throw new Error("network forbidden");
  });
  const rows = await Promise.all(
    [0, 1, 2, 3, 4].map((trial) =>
      complete(
        { ...request, trial, temperature: 1 },
        { OPENAI_API_KEY: "unused" },
        network,
      ),
    ),
  );
  expect(PROVENANCE).toContain("not model measurements");
  expect(summarize(rows)).toEqual({
    runs: 5,
    completed: 4,
    unique: 4,
    meanWords: 5.75,
  });
  expect(network).not.toHaveBeenCalled();
  await expect(
    complete({ ...request, prompt: "different" }, {}, network),
  ).rejects.toThrow("LIVE=1 BACKEND=ollama");
});
it("Ollama adapter sends only the intended knobs and preserves stop reason", async () => {
  const network = vi.fn(async () => ({
    response: "partial",
    done: true,
    done_reason: "length",
  }));
  const result = await complete(
    { ...request, temperature: 0.2 },
    { LIVE: "1", BACKEND: "ollama", OLLAMA_MODEL: "installed-test" },
    network,
  );
  expect(result).toEqual({ text: "partial", reason: "length" });
  expect(network.mock.calls).toEqual([
    [
      "http://127.0.0.1:11434/api/generate",
      {
        model: "installed-test",
        prompt: PROMPT,
        stream: false,
        options: { num_predict: 64, temperature: 0.2 },
      },
      {},
    ],
  ]);
});
it("provider adapter omits sampling controls, preserves refusal, and requires opt-in", async () => {
  const network = vi.fn(async () => ({
    choices: [{ message: { refusal: "No" }, finish_reason: "stop" }],
  }));
  const env = {
    LIVE: "1",
    BACKEND: "openai",
    OPENAI_MODEL: "account-test",
    OPENAI_API_KEY: "test-only",
  };
  expect(await complete(request, env, network)).toEqual({
    text: "",
    reason: "refusal",
  });
  expect(network.mock.calls).toEqual([
    [
      "https://api.openai.com/v1/chat/completions",
      {
        model: "account-test",
        messages: [{ role: "user", content: PROMPT }],
        max_completion_tokens: 64,
        store: false,
      },
      { Authorization: "Bearer test-only" },
    ],
  ]);
  await expect(
    complete({ ...request, temperature: 1 }, env, network),
  ).rejects.toThrow("omit temperature");
  await expect(complete(request, { LIVE: "1" }, network)).rejects.toThrow(
    "BACKEND",
  );
});
it("local route defaults to the pinned model; OLLAMA_MODEL overrides it", async () => {
  const network = vi.fn(async () => ({ response: "ok", done: true }));
  await complete(request, { LIVE: "1", BACKEND: "ollama" }, network);
  await complete(
    request,
    { LIVE: "1", BACKEND: "ollama", OLLAMA_MODEL: "other:1b" },
    network,
  );
  const models = network.mock.calls.map(
    (c) => (c as unknown as [string, { model: string }])[1].model,
  );
  expect(models).toEqual([PINNED_OLLAMA_MODEL, "other:1b"]);
  expect(PINNED_OLLAMA_MODEL).toBe("llama3.2:1b");
});
it("the recorded model is the one for the backend actually used", () => {
  const both = { OLLAMA_MODEL: "local:1b", OPENAI_MODEL: "account-test" };
  expect(liveModel({ ...both, BACKEND: "openai" })).toBe("account-test");
  expect(liveModel({ ...both, BACKEND: "ollama" })).toBe("local:1b");
  expect(liveModel({ BACKEND: "ollama" })).toBe(PINNED_OLLAMA_MODEL);
  expect(() => liveModel({ BACKEND: "openai" })).toThrow(Error);
  expect(() => liveModel({})).toThrow("BACKEND");
});
it("malformed envelopes, failed transport, and invalid budgets are not retried", async () => {
  const env = { LIVE: "1", BACKEND: "ollama", OLLAMA_MODEL: "test" };
  const invalid = vi.fn(async () => ({ response: "x", done: false }));
  await expect(complete(request, env, invalid)).rejects.toThrow("envelope");
  expect(invalid).toHaveBeenCalledTimes(1);
  const failed = vi.fn(async () => {
    throw new Error("offline");
  });
  await expect(complete(request, env, failed)).rejects.toThrow("offline");
  expect(failed).toHaveBeenCalledTimes(1);
  await expect(
    complete({ ...request, maxOutput: 257 }, env, failed),
  ).rejects.toThrow("invalid request");
  expect(failed).toHaveBeenCalledTimes(1);
});
