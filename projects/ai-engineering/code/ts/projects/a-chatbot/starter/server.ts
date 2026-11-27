/**
 * Project A, given code: start the chatbot on http://127.0.0.1:8787/.
 *
 *   pnpm exec tsx projects/a-chatbot/starter/server.ts      your code
 *   pnpm exec tsx projects/a-chatbot/solution/server.ts     the reference
 *
 * Offline by default: every provider replays its EXAMPLE recording from Chapter 7, so
 * no key and no network are needed. LIVE=1 uses the network with keys from the
 * environment (each message is then a billable request), and LOCAL_ONLY=1 locks the app
 * to providers on this machine.
 */
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { ChatService } from "./chatbot.ts";
import { liveConnections, recordedConnections } from "./registry.ts";

type Environment = Record<string, string | undefined>;

export const PORT = 8787;

export function createService(env: Environment = process.env): ChatService {
  return new ChatService({
    connections:
      env.LIVE === "1" ? liveConnections(env) : recordedConnections(),
    lockLocalOnly: env.LOCAL_ONLY === "1",
  });
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return (
      pathToFileURL(realpathSync(entry)).href ===
      pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href
    );
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const service = createService();
  const view = service.providers();
  // Loopback only: the API has no login, so it must not be reachable from the network.
  const server = serve({
    fetch: createApp(service, {
      allowedHosts: [`127.0.0.1:${PORT}`, `localhost:${PORT}`],
    }).fetch,
    port: PORT,
    hostname: "127.0.0.1",
  });
  console.log(
    `Project A on http://127.0.0.1:${PORT}/ (${view.mode === "live" ? "LIVE: real requests" : "offline: EXAMPLE recordings"}${view.localOnly ? ", local only" : ""})`,
  );
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => server.close(() => process.exit(0)));
  }
}
