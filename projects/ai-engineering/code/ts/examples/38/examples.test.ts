import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  issue,
  providerKey,
  retrieve,
  retrieveThenFilter,
  type Session,
  verify,
} from "./lore_rag.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (args: string[]) =>
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 20_000,
  });

const NOW = 1_000_000;
const alice: Session = {
  userId: "alice",
  tenantId: "sre",
  groups: ["sre"],
  scopes: ["chat:read"],
  exp: NOW + 60,
};

describe("Chapter 38 example: tokens, filtered retrieval, replay, recorded keys", () => {
  it("matches its recording and the Python track", () => {
    const expected = readFileSync(
      new URL("lore_rag.txt", import.meta.url),
      "utf8",
    );
    expect(run(["examples/38/lore_rag.ts"])).toBe(expected);
    expect(expected).toBe(
      readFileSync(
        new URL("../../../py/examples/38/lore_rag.txt", import.meta.url),
        "utf8",
      ),
    );
  });

  it("rejects a token whose payload was changed or that has expired", () => {
    const token = issue(alice);
    expect(verify(token, NOW)?.userId).toBe("alice");
    const [, payload, mac] = token.split(".");
    const other = issue({ ...alice, groups: ["admin"] }).split(".")[1];
    expect(verify(`lore.${other}.${mac}`, NOW)).toBeNull();
    expect(verify(`lore.${payload}.${mac}`, NOW + 61)).toBeNull();
  });

  it("never returns another tenant's document, and filters before the cut", () => {
    const carol = { ...alice, tenantId: "payments", groups: ["payments"] };
    const query = "restart the pager after a failed deploy";
    expect(retrieve(query, carol, 2).map((r) => r.id)).toEqual([
      "pay-01",
      "pay-02",
    ]);
    expect(retrieveThenFilter(query, carol, 2)).toEqual([]);
  });

  it("gives a different provider key when the context differs", () => {
    const req = (content: string) => ({
      purpose: "chat",
      model: "m",
      tenantId: "t",
      messages: [{ role: "user", content }],
    });
    expect(providerKey(req("a"))).toBe(providerKey(req("a")));
    expect(providerKey(req("a"))).not.toBe(providerKey(req("b")));
  });
});
