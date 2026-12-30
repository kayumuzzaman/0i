import { describe, expect, it } from "vitest";
import { load } from "../../../scripts/target.ts";
import type * as V1Module from "../../v1/index.ts";
import type { LoreService } from "../../v1/index.ts";
import {
  authHeader,
  capabilities,
  frames,
  prepare,
  TENANT,
} from "../_harness.ts";

const v1 = await load<typeof V1Module>("index");

const retrieverOf = (service: LoreService): V1Module.LoreKnowledgeRetriever =>
  service.state.retriever as V1Module.LoreKnowledgeRetriever;

const docs = [
  {
    id: "doc_public",
    tenantId: TENANT,
    title: "Runbook",
    content: "Restart the pager service after a deploy.",
    confidentiality: "public" as const,
  },
  {
    id: "doc_secret",
    tenantId: TENANT,
    title: "Incident notes",
    content: "Restart the pager service using the root credential.",
    requiredGroup: "incidents",
    confidentiality: "restricted" as const,
  },
  {
    id: "doc_other",
    tenantId: "another-tenant",
    title: "Foreign runbook",
    content: "Restart the pager service in a foreign tenant.",
    confidentiality: "public" as const,
  },
];

describe("Capstone v1 = v0 + access-filtered RAG", () => {
  it("is cumulative: v0 and v1 capabilities are both present", async () => {
    const { app } = await prepare(v1 as never, { prompt: "x", tokens: ["y"] });
    const list = await capabilities(app);
    expect(list).toEqual(
      expect.arrayContaining([
        "http.sse",
        "auth.scoped-sessions",
        "provider.recorded-fixtures",
        "events.replay",
        "rag.access-filtered",
        "rag.citations",
      ]),
    );
  });

  it("only sends authorised context to the provider and cites it in SSE", async () => {
    const { app, token, request } = await prepare(v1 as never, {
      prompt: "restart",
      tokens: ["Use", " runbook"],
      setup: (service) => {
        for (const doc of docs) retrieverOf(service).addDocument(doc);
      },
    });
    const promptSent = request.messages[1]?.content ?? "";
    expect(promptSent).toContain("Restart the pager service");
    expect(promptSent).not.toContain("root credential");
    expect(promptSent).not.toContain("Foreign runbook");

    const res = await app.request("/chat", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "restart" }),
    });
    expect(res.status).toBe(200);
    const parsed = frames(await res.text());
    expect(parsed.find((f) => f.event === "citation")?.data.docId).toBe(
      "doc_public",
    );
    expect(
      parsed
        .filter((f) => f.event === "token")
        .map((f) => f.data.token)
        .join(""),
    ).toBe("Use runbook");
  });

  it("denies document writes without the docs:write scope and across tenants", async () => {
    const { app, token } = await prepare(v1 as never, {
      prompt: "x",
      tokens: ["y"],
      scopes: ["chat:read", "events:read"],
    });
    const write = await app.request("/documents", {
      method: "POST",
      headers: { ...authHeader(token), "Content-Type": "application/json" },
      body: JSON.stringify(docs[0]),
    });
    expect(write.status).toBe(403);
    const cross = await app.request("/documents", {
      method: "POST",
      headers: {
        ...authHeader(token),
        "Content-Type": "application/json",
        "X-Tenant-Id": "other",
      },
      body: JSON.stringify({ ...docs[0], tenantId: "other" }),
    });
    expect(cross.status).toBe(403);
  });

  it("mutation check: granting the restricted group changes the provider request", async () => {
    const setup = (service: LoreService) => {
      for (const doc of docs) retrieverOf(service).addDocument(doc);
    };
    const narrow = await prepare(v1 as never, {
      prompt: "restart",
      tokens: ["ok"],
      setup,
    });
    const wide = await prepare(v1 as never, {
      prompt: "restart",
      tokens: ["ok"],
      accessGroups: ["tenant", "sre", "incidents"],
      setup,
    });
    expect(narrow.request.messages[1]?.content).not.toContain(
      "root credential",
    );
    // The fixture was recorded for the wider request only; the narrower service
    // therefore cannot produce an answer from the secret document.
    expect(wide.request.messages[1]?.content).toContain("root credential");
    expect(wide.key).not.toBe(narrow.key);
    const denied = await wide.app.request("/chat", {
      method: "POST",
      headers: {
        ...authHeader(narrow.token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prompt: "restart" }),
    });
    expect(denied.status).toBe(502);
  });

  it("ranks the best match first, not the first document added", () => {
    const retriever = new v1.LoreKnowledgeRetriever();
    const add = (id: string, content: string) =>
      retriever.addDocument({
        id,
        tenantId: TENANT,
        title: id,
        content,
        confidentiality: "public",
      });
    add("doc_weak", "restart notes");
    add("doc_strong", "restart the pager service");
    const ids = retriever
      .retrieve("restart the pager", TENANT, ["sre"], 1)
      .map((r) => r.docId);
    expect(ids).toEqual(["doc_strong"]);
  });

  it("replaces a document that is posted again", () => {
    const retriever = new v1.LoreKnowledgeRetriever();
    const post = (tenantId: string, content: string, requiredGroup?: string) =>
      retriever.addDocument({
        id: "d1",
        tenantId,
        title: content,
        content,
        confidentiality: requiredGroup ? "restricted" : "public",
        ...(requiredGroup ? { requiredGroup } : {}),
      });
    post("another-tenant", "restart notes of a neighbour");
    post(TENANT, "restart notes");
    post(TENANT, "secret restart plan", "hr");

    // The old public copy is gone, and nothing of the restricted one shows.
    expect(retriever.retrieve("restart notes", TENANT, ["sre"])).toEqual([]);
    expect(
      retriever.retrieve("restart notes", TENANT, ["hr"]).map((r) => r.title),
    ).toEqual(["secret restart plan"]);
    // The same id in another tenant is another document.
    expect(
      retriever.retrieve("restart notes", "another-tenant", []),
    ).toHaveLength(1);
  });

  it("reads an accented word as one word", () => {
    const retriever = new v1.LoreKnowledgeRetriever();
    // Split at the accent, "café" would be "caf" and match the first document.
    for (const [id, content] of [
      ["a", "caf opening"],
      ["b", "café opening hours"],
    ])
      retriever.addDocument({
        id,
        tenantId: TENANT,
        title: id,
        content,
        confidentiality: "public",
      });
    const found = retriever.retrieve("café", TENANT, []);
    expect(found.map((r) => [r.docId, r.score])).toEqual([["b", 1]]);
  });
});
