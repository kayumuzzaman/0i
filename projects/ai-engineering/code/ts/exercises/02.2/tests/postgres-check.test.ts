import { expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as Solution from "../solution/index.ts";

const { runDoctor, exitCode } = await load<typeof Solution>("index");

const TEXT = "Postgres is not reachable on localhost:5432 — run make up";

function env(portOpen: (host: string, port: number) => Promise<boolean>) {
  return {
    async run(cmd: string) {
      return { code: 0, stdout: `${cmd} 1.0\n` };
    },
    portOpen,
  };
}

it("fails with the exact text when the port is closed", async () => {
  const checks = await runDoctor(env(async () => false));
  const postgres = checks.filter((c) => c.name === "postgres");
  expect(postgres).toHaveLength(1);
  expect(postgres[0]?.status).toBe("error");
  expect(postgres[0]?.detail).toBe(TEXT);
  expect(postgres[0]?.nextStep).toBe("make up");
  expect(exitCode(checks)).toBe(1);
});

it("is ok when the port is open", async () => {
  const checks = await runDoctor(env(async () => true));
  const postgres = checks.find((c) => c.name === "postgres");
  expect(postgres?.status).toBe("ok");
  expect(postgres?.nextStep).toBe("");
  expect(postgres?.detail).not.toBe("");
  expect(exitCode(checks)).toBe(0);
});

it("asks about localhost:5432", async () => {
  const asked: Array<[string, number]> = [];
  await runDoctor(
    env(async (host, port) => {
      asked.push([host, port]);
      return true;
    }),
  );
  expect(asked).toEqual([["localhost", 5432]]);
});

it("treats a throwing probe as closed", async () => {
  const checks = await runDoctor(
    env(async () => {
      throw new Error("boom");
    }),
  );
  expect(checks.find((c) => c.name === "postgres")?.detail).toBe(TEXT);
});

it("keeps the node and git checks", async () => {
  const checks = await runDoctor(env(async () => true));
  expect(checks.map((c) => c.name).sort()).toEqual(["git", "node", "postgres"]);
  expect(checks.find((c) => c.name === "node")?.status).toBe("ok");
});
