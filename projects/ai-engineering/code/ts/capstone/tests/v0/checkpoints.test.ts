import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V0Module from "../../v0/index.ts";
import {
  authHeader,
  frames,
  NOW,
  prepare,
  sessionFor,
  TENANT,
  USER,
} from "../_harness.ts";

const v0 = await load<typeof V0Module>("index");

describe("Capstone v0: HTTP, scoped auth, SSE replay and provider seam", () => {
  it("issues and verifies scoped tokens; rejects tampering, expiry and bad signatures", () => {
    const auth = new v0.LoreAuthManager("test-secret");
    const token = auth.createSessionToken(
      {
        userId: USER,
        tenantId: TENANT,
        role: "admin",
        accessGroups: ["sre"],
        scopes: ["chat:read"],
      },
      3600,
      1000,
    );
    const session = auth.verifySessionToken(token, 2000);
    expect(session?.scopes).toEqual(["chat:read"]);
    expect(session?.accessGroups).toEqual(["sre"]);
    expect(auth.verifySessionToken(token, 5000)).toBeNull();
    expect(auth.verifySessionToken(`${token}x`, 2000)).toBeNull();
    expect(
      auth.verifySessionToken(token.replace("lore.", "evil."), 2000),
    ).toBeNull();
  });

  it("streams the recorded completion, emits usage and replays by cursor", async () => {
    const { app, token, request, key } = await prepare(v0 as never, {
      prompt: "status",
      tokens: ["He", "llo"],
    });
    const res = await app.request("/chat", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "status" }),
    });
    expect(res.status).toBe(200);
    const parsed = frames(await res.text());
    expect(parsed.map((f) => f.event)).toEqual([
      "meta",
      "token",
      "token",
      "usage",
      "finish",
    ]);
    expect(parsed[0]?.data.requestKey).toBe(key);
    expect(parsed[1]?.data.token).toBe("He");
    expect(parsed[2]?.data.token).toBe("llo");
    expect(parsed[3]?.data.outputTokens).toBe(2);
    expect(parsed[4]?.data.reason).toBe("stop");
    expect(v0.providerKey(request)).toBe(key);

    const replay = await app.request(`/events?cursor=1`, {
      headers: authHeader(token),
    });
    const replayed = (await replay.json()) as { events: Array<{ id: number }> };
    expect(replayed.events.map((e) => e.id)).toEqual([2, 3, 4, 5]);
  });

  it("replays only the caller's own events", async () => {
    const prepared = await prepare(v0 as never, {
      prompt: "salary plan",
      tokens: ["secret answer"],
    });
    const { app, token } = prepared;
    const chat = await app.request("/chat", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "salary plan" }),
    });
    await chat.text();
    const replay = async (credential: string) => {
      const res = await app.request("/events?cursor=0", {
        headers: authHeader(credential),
      });
      expect(res.status).toBe(200);
      return JSON.stringify(await res.json());
    };
    expect(await replay(token)).toContain("secret answer");
    for (const other of [
      { tenantId: "team_other", userId: "usr_bob" },
      // The same user id in another tenant is another person.
      { tenantId: "team_other", userId: USER },
      { tenantId: TENANT, userId: "usr_bob" },
    ]) {
      const seen = JSON.parse(await replay(sessionFor(prepared, other))) as {
        events: unknown[];
      };
      expect(seen.events, JSON.stringify(other)).toEqual([]);
    }
  });

  it("does not accept a session signed with a key from the source code", () => {
    const user = { userId: USER, tenantId: TENANT, scopes: ["admin"] };
    const forged = new v0.LoreAuthManager("kestrel-secret-key-2026");
    const unconfigured = new v0.LoreService().auth;
    for (const signer of [forged, new v0.LoreAuthManager()]) {
      const token = signer.createSessionToken(user, 3600, NOW);
      expect(unconfigured.verifySessionToken(token, NOW)).toBeNull();
    }
    const own = unconfigured.createSessionToken(user, 3600, NOW);
    expect(unconfigured.verifySessionToken(own, NOW)?.userId).toBe(USER);
  });

  it("mints a session over HTTP only with the development flag", async () => {
    const ask = (service: V0Module.LoreService) =>
      v0.createApp({ service }).request("/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: USER,
          tenantId: TENANT,
          scopes: ["admin"],
        }),
      });
    expect((await ask(v0.createService())).status).toBe(403);
    const open = await ask(v0.createService({ allowDevSessions: true }));
    expect(open.status).toBe(200);
  });

  it("denies missing scope, cross-tenant calls and invalid credentials", async () => {
    const { app, token, service } = await prepare(v0 as never, {
      prompt: "status",
      tokens: ["ok"],
    });
    const limited = service.auth.createSessionToken(
      {
        userId: USER,
        tenantId: TENANT,
        scopes: ["events:read"],
      },
      3600,
      NOW,
    );
    const chat = (credential: string, tenantId: string) =>
      app.request("/chat", {
        method: "POST",
        headers: {
          ...authHeader(credential),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt: "status", tenantId }),
      });
    expect((await chat(limited, TENANT)).status).toBe(403);
    expect((await chat(token, "other-tenant")).status).toBe(403);
    expect((await chat("bogus", TENANT)).status).toBe(401);
  });

  it("serves the capability manifest over a real loopback HTTP server", async () => {
    const { app } = await prepare(v0 as never, { prompt: "x", tokens: ["y"] });
    const server = v0.startServer(app, 0);
    await new Promise<void>((resolve) =>
      server.once("listening", () => resolve()),
    );
    try {
      const address = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${address.port}/capabilities`);
      const body = (await res.json()) as { capabilities: string[] };
      expect(res.status).toBe(200);
      expect(body.capabilities).toContain("auth.scoped-sessions");
      expect(body.capabilities).toContain("http.sse");
    } finally {
      server.close();
    }
  });

  it("fails when the recorded fixture does not match the request the service builds", async () => {
    const service = new v0.LoreService();
    const request = service.buildChatRequest({
      model: "m",
      prompt: "p",
      tenantId: TENANT,
    });
    const provider = new v0.RecordedProvider({});
    await expect(provider.complete(request)).rejects.toThrow(
      v0.ProviderFixtureMissingError,
    );
  });

  it("refuses a strange header or body instead of crashing", async () => {
    const { app, service, token } = await prepare(v0 as never, {
      prompt: "status",
      tokens: ["ok"],
    });
    for (const credential of ["lore.a.é", "lore.é.a"])
      expect(service.auth.verifySessionToken(credential, NOW)).toBeNull();
    for (const body of ["null", "[]", '"text"', "{not json", ""]) {
      const res = await app.request("/chat", {
        method: "POST",
        headers: { ...authHeader(token), "Content-Type": "application/json" },
        body,
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: "prompt must be a non-empty string",
      });
    }
  });

  it("keeps an empty scope list empty", () => {
    const auth = new v0.LoreAuthManager("test-secret");
    const token = auth.createSessionToken(
      { userId: USER, tenantId: TENANT, accessGroups: [], scopes: [] },
      3600,
      NOW,
    );
    expect(auth.verifySessionToken(token, NOW)).toMatchObject({
      scopes: [],
      accessGroups: [],
    });
  });
});
