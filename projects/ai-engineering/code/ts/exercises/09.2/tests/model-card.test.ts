import { expect, it, vi } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { parseModelCard, fetchModelCard } = await load<typeof Solution>("index");

// Field names follow what the Hub API returned on 2026-11-19 (fact ch9-hf-hub-api). EXAMPLE values.
const raw = {
  id: "example-org/tiny-chat",
  pipeline_tag: "text-generation",
  tags: ["transformers", "chat"],
  downloads: 1200,
  likes: 7,
  cardData: { license: "apache-2.0" },
  siblings: [{ rfilename: "ignored.txt" }],
};

it("maps the Hub fields onto a card", () => {
  expect(parseModelCard(raw)).toEqual({
    id: "example-org/tiny-chat",
    task: "text-generation",
    license: "apache-2.0",
    tags: ["transformers", "chat"],
    downloads: 1200,
    likes: 7,
  });
});
it("uses null or an empty list for what is absent, and copies the tags", () => {
  const card = parseModelCard({ id: "a/b", downloads: 0, likes: 0 });
  expect(card).toEqual({
    id: "a/b",
    task: null,
    license: null,
    tags: [],
    downloads: 0,
    likes: 0,
  });
  const tags = ["x"];
  const copy = parseModelCard({ ...raw, tags });
  copy.tags.push("y");
  expect(tags).toEqual(["x"]);
  expect(
    parseModelCard({ ...raw, cardData: { license: 7 } }).license,
  ).toBeNull();
  expect(parseModelCard({ ...raw, cardData: "apache-2.0" }).license).toBeNull();
});
it("rejects malformed JSON", () => {
  for (const bad of [null, undefined, "text", 3, [], [raw]])
    expect(() => parseModelCard(bad)).toThrow(Error);
  for (const id of [undefined, 3, "", "  "])
    expect(() => parseModelCard({ ...raw, id })).toThrow(Error);
  expect(() => parseModelCard({ ...raw, pipeline_tag: 7 })).toThrow(Error);
  expect(() => parseModelCard({ ...raw, tags: "chat" })).toThrow(Error);
  expect(() => parseModelCard({ ...raw, tags: ["ok", 3] })).toThrow(Error);
  for (const n of [
    undefined,
    "5",
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ]) {
    expect(() => parseModelCard({ ...raw, downloads: n })).toThrow(Error);
    expect(() => parseModelCard({ ...raw, likes: n })).toThrow(Error);
  }
});
it("fetches the documented URL once", async () => {
  const getJson = vi.fn(async (_url: string): Promise<unknown> => raw);
  expect((await fetchModelCard("example-org/tiny-chat", getJson)).likes).toBe(
    7,
  );
  expect(getJson).toHaveBeenCalledTimes(1);
  expect(getJson).toHaveBeenCalledWith(
    "https://huggingface.co/api/models/example-org/tiny-chat",
  );
});
it("rejects a bad id before any request", async () => {
  const getJson = vi.fn(async (_url: string): Promise<unknown> => raw);
  for (const id of [
    "",
    "noslash",
    "a/b/c",
    "/b",
    "a/",
    "../x",
    "a/..",
    "a b/c",
    "a/b?x=1",
    "a/b#c",
    "-a/b",
    "a/b\n",
  ]) {
    await expect(fetchModelCard(id, getJson)).rejects.toThrow(Error);
  }
  expect(getJson).not.toHaveBeenCalled();
});
it("passes a request failure through and rejects a bad body", async () => {
  const failure = new Error("offline");
  await expect(
    fetchModelCard("a/b", async () => {
      throw failure;
    }),
  ).rejects.toBe(failure);
  await expect(
    fetchModelCard("a/b", async () => ({ id: "a/b" })),
  ).rejects.toThrow(Error);
});
