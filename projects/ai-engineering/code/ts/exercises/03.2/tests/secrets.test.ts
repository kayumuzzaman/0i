import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { findSecrets } = await load<typeof Solution>("index");

// EXAMPLE values: made up for the test, never real credentials.
const KEY = `sk-proj-${"A1b2C3d4E5".repeat(3)}`;
const TOKEN = `ghp_${"Z9y8X7w6V5".repeat(4)}`;

it("test_secret_detector_flags_known_patterns_not_prose", () => {
  const text = `export KEY=${KEY}\ntoken: "${TOKEN}"\n`;
  const found = findSecrets(text);
  expect(found.map((f) => f.kind)).toEqual(["api-key", "github-token"]);
  for (const f of found)
    expect(text.slice(f.start, f.end)).toMatch(/^(sk-|ghp_)/);
  expect(text.slice(found[0]?.start, found[0]?.end)).toBe(KEY);
  expect(text.slice(found[1]?.start, found[1]?.end)).toBe(TOKEN);
  expect(found.map((f) => f.preview)).toEqual(["sk-pro…", "ghp_Z9…"]);
  expect(JSON.stringify(found)).not.toContain(KEY);
  expect(JSON.stringify(found)).not.toContain(TOKEN);
});

it("ignores prose, prefixes alone and lookalikes inside words", () => {
  const prose = [
    "We use sk-learn for the baseline; the task-list is short.",
    "GitHub classic tokens start with the ghp_ prefix.",
    "desk-booking-service-for-the-kestrel-team",
    `${"x".repeat(3)}ghp_${"a".repeat(36)}`,
    `my-sk-${"a".repeat(24)}`, // a hyphen before sk- is part of the run
    `_sk-${"a".repeat(24)}`,
    `sk-${"a".repeat(19)}`,
    `ghp_${"a".repeat(29)}`,
    "",
  ];
  for (const text of prose) expect(findSecrets(text), text).toEqual([]);
});

it("lets a hyphen start a github token but not an api key", () => {
  const text = `x-${TOKEN}`;
  const found = findSecrets(text);
  expect(found.map((f) => [f.kind, f.start])).toEqual([["github-token", 2]]);
});

it("takes the whole run and sorts by position", () => {
  const text = `(${TOKEN}) then ${KEY}.`;
  const found = findSecrets(text);
  expect(found.map((f) => f.kind)).toEqual(["github-token", "api-key"]);
  expect(found[0]?.start).toBe(1);
  expect(found[1]?.end).toBe(text.length - 1);
});
