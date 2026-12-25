import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V7Module from "../../v7/index.ts";
import { NOW, prepare, TENANT, USER } from "../_harness.ts";

const v7 = await load<typeof V7Module>("index");

interface Operation {
  security?: Array<Record<string, string[]>>;
  responses: Record<string, unknown>;
}

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../capstone/contract/openapi.json", import.meta.url),
    "utf-8",
  ),
) as { paths: Record<string, Record<string, Operation>> };

const operations = Object.entries(contract.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, operation]) => ({
    method: method.toUpperCase(),
    path,
    operation,
    scope: operation.security?.[0]?.session?.[0],
  })),
);

describe("The OpenAPI contract of the capstone", () => {
  it("names the routes that the service has, and no other", async () => {
    const { app } = await prepare(v7 as never, { prompt: "x", tokens: ["y"] });
    const built = new Set(app.routes.map((r) => `${r.method} ${r.path}`));
    const named = operations.map((o) => `${o.method} ${o.path}`);
    expect(named.sort()).toEqual([...built].sort());
  });

  it("names the scope of each route and every status that an empty call gets", async () => {
    const { app, service, token } = await prepare(v7 as never, {
      prompt: "x",
      tokens: ["y"],
    });
    const only = (scopes: string[]) =>
      service.auth.createSessionToken(
        { userId: USER, tenantId: TENANT, scopes: scopes as never },
        3600,
        NOW,
      );
    for (const { method, path, operation, scope } of operations) {
      const call = async (bearer: string) => {
        const res = await app.request(path, {
          method,
          headers: { Authorization: `Bearer ${bearer}` },
          ...(method === "POST" ? { body: "{}" } : {}),
        });
        return String(res.status);
      };
      const name = `${method} ${path}`;
      expect(Object.keys(operation.responses), name).toContain(
        await call(token),
      );
      if (!scope) continue;
      expect(operation.responses, name).toHaveProperty("401");
      expect(operation.responses, name).toHaveProperty("403");
      expect(await call("wrong"), name).toBe("401");
      expect(await call(only([])), name).toBe("403");
      // The named scope is enough: the answer is about the empty body, not the token.
      expect(["401", "403"], name).not.toContain(await call(only([scope])));
    }
  });
});
