import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { nodeCheck } = await load<typeof Solution>("index");

const node = (version: string | null) => ({
  async run() {
    return version === null ? null : { code: 0, stdout: `${version}\n` };
  },
});

it("keeps 26 as the default minimum", async () => {
  expect((await nodeCheck(node("v26.0.0"))).status).toBe("ok");
  const old = await nodeCheck(node("v25.9.0"), []);
  expect(old.status).toBe("error");
  expect(old.detail).toContain("26");
  expect(old.nextStep).not.toBe("");
});

it("takes the minimum from --min-node=N", async () => {
  expect((await nodeCheck(node("v24.1.0"), ["--min-node=24"])).status).toBe(
    "ok",
  );
  const old = await nodeCheck(node("v23.9.0"), ["--min-node=24"]);
  expect(old.status).toBe("error");
  expect(old.detail).toContain("24");
  const tooNew = await nodeCheck(node("v26.13.0"), ["--min-node=30"]);
  expect(tooNew.status).toBe("error");
  expect(tooNew.detail).toContain("30");
});

it("ignores other tokens", async () => {
  expect(
    (await nodeCheck(node("v25.0.0"), ["--json", "--min-node=25", "x"])).status,
  ).toBe("ok");
});

it("reports a missing node", async () => {
  const check = await nodeCheck(node(null), ["--min-node=24"]);
  expect(check.status).toBe("missing");
  expect(check.nextStep).not.toBe("");
});

it("rejects a bad minimum, naming the flag", async () => {
  for (const bad of [
    "abc",
    "0",
    "-1",
    "+5",
    "2.5",
    "1e2",
    "0x10",
    "24x",
    " 24",
    "24 ",
    "24\n",
    "²",
    "٢٤",
    "",
  ]) {
    await expect(
      nodeCheck(node("v26.0.0"), [`--min-node=${bad}`]),
    ).rejects.toThrow(/--min-node/);
  }
});
