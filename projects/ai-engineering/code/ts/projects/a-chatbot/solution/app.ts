/**
 * Project A reference solution: the HTTP API (Hono). The Python track serves the same
 * endpoints with the same status codes and the same events, so the one web page in
 * code/shared/a-chatbot-web works with either backend.
 *
 *   GET  /api/providers          the providers, the current choice, local-only mode
 *   POST /api/providers/select   {provider?, model?, localOnly?} -> the same view
 *   GET  /api/history            {messages}
 *   POST /api/history            {messages} replaces the conversation -> {messages}
 *   POST /api/chat               {message, thinkHarder?} -> text/event-stream:
 *                                start, delta..., then done or error
 *   GET  /                       the web page
 *
 * Every error is {"error": "..."}. The server is for this machine only:
 * - every POST must send content-type application/json. A page on another site cannot
 *   send that without a CORS preflight, which this server never answers, so it cannot
 *   spend your keys through your browser;
 * - with allowedHosts (server.ts passes 127.0.0.1 and localhost on its port), any other
 *   Host is refused, so a hostile domain that resolves to 127.0.0.1 (DNS rebinding)
 *   cannot read the API either;
 * - request bodies are capped at MAX_BODY_BYTES.
 */
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE } from "hono/streaming";
import { type ChatService, RequestError } from "./chatbot.ts";

export const WEB_ROOT = fileURLToPath(
  new URL("../../../../shared/a-chatbot-web", import.meta.url),
);

/**
 * 8 MiB: room for the largest history the page can send back (MAX_TURNS turns of
 * MAX_MESSAGE characters, at most 4 bytes each in UTF-8: 6.4 MB) plus the JSON around it.
 */
export const MAX_BODY_BYTES = 8 * 1024 * 1024;

const ROUTES: Record<string, string[]> = {
  "/api/providers": ["GET"],
  "/api/providers/select": ["POST"],
  "/api/history": ["GET", "POST"],
  "/api/chat": ["POST"],
};

async function readJson(c: Context): Promise<Record<string, unknown>> {
  const type = c.req.header("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new RequestError(415, "send content-type: application/json");
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new RequestError(400, "the body is not valid JSON");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new RequestError(400, "the body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

export type AppOptions = {
  webRoot?: string;
  /** Host header values to serve, such as "127.0.0.1:8787"; left out, any host. */
  allowedHosts?: string[];
};

export function createApp(
  service: ChatService,
  options: AppOptions = {},
): Hono {
  const app = new Hono();
  const { webRoot = WEB_ROOT, allowedHosts } = options;

  app.onError((error, c) => {
    if (error instanceof RequestError) {
      return c.json({ error: error.message }, error.status as 400);
    }
    console.error(error); // the detail stays in the server's log
    return c.json({ error: "internal server error" }, 500);
  });

  app.use("*", async (c, next) => {
    if (allowedHosts && !allowedHosts.includes(new URL(c.req.url).host)) {
      return c.json(
        { error: "this server only answers to 127.0.0.1 and localhost" },
        403,
      );
    }
    await next();
  });

  app.use(
    "/api/*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) =>
        c.json(
          { error: `the body is larger than ${MAX_BODY_BYTES} bytes` },
          413,
        ),
    }),
  );

  app.get("/api/providers", (c) => c.json(service.providers()));

  app.post("/api/providers/select", async (c) =>
    c.json(service.select(await readJson(c))),
  );

  app.get("/api/history", (c) => c.json({ messages: service.history() }));

  app.post("/api/history", async (c) => {
    const body = await readJson(c);
    return c.json({ messages: service.replaceHistory(body.messages) });
  });

  // #region chat-route
  app.post("/api/chat", async (c) => {
    const body = await readJson(c);
    // Aborted when the browser disconnects or presses Stop: the provider request stops too.
    const cancel = new AbortController();
    c.req.raw.signal.addEventListener("abort", () => cancel.abort());
    // chat() checks the request before anything streams, so a bad one is a plain 400.
    const events = service.chat({
      message: body.message,
      thinkHarder: body.thinkHarder,
      signal: cancel.signal,
    });
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => cancel.abort());
      for await (const e of events) {
        await stream.writeSSE({ event: e.event, data: JSON.stringify(e.data) });
      }
    });
  });
  // #endregion chat-route

  // Any other /api request: 405 for a known path with the wrong method, else 404.
  app.all("/api/*", (c) =>
    ROUTES[c.req.path]
      ? c.json({ error: `use ${ROUTES[c.req.path]?.join(" or ")}` }, 405)
      : c.json({ error: "not found" }, 404),
  );

  app.use("/*", serveStatic({ root: webRoot }));
  app.notFound((c) => c.json({ error: "not found" }, 404));
  return app;
}
