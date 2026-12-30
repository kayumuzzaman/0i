// Chapter 35: the health endpoints and the graceful shutdown a deployed LLM
// service needs.
//
// - GET /healthz (liveness): is this process able to make progress? It checks
//   nothing outside the process. If it checked the model provider, a provider
//   outage would fail every copy's liveness probe at once and the platform
//   would restart all of them, which cures nothing.
// - GET /readyz (readiness): should this copy get new requests? False until
//   the configuration has loaded, and false again once the process has been
//   told to stop, so the load balancer drains it before it exits.
//
// With no arguments it runs a self-test on a free port on 127.0.0.1 and prints
// what the book shows. With --serve it keeps running (PORT, default 8080) and
// drains on SIGTERM. The Python twin, health_server.py, prints the same.
import { createServer, get as httpGet, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const state = { releaseId: null as string | null, draining: false };

/** Python's json.dumps(body, sort_keys=True) layout, so both tracks print the same. */
function pyJson(body: Record<string, string>): string {
  const keys = Object.keys(body).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}: ${JSON.stringify(body[k])}`).join(", ")}}`;
}

export function makeServer(): Server {
  return createServer((req, res) => {
    let status = 404;
    let body: Record<string, string> = { status: "not found" };
    if (req.url === "/healthz") {
      status = 200;
      body = { status: "ok" };
    } else if (req.url === "/readyz") {
      if (state.releaseId === null) {
        status = 503;
        body = { status: "not ready", reason: "config not loaded" };
      } else if (state.draining) {
        status = 503;
        body = { status: "not ready", reason: "draining" };
      } else {
        status = 200;
        body = { status: "ready", release: state.releaseId };
      }
    }
    const data = pyJson(body);
    res.writeHead(status, {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(data),
    });
    res.end(data);
  });
}

function get(port: number, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    httpGet({ host: "127.0.0.1", port, path, agent: false }, (res) => {
      let raw = "";
      res.on("data", (chunk) => {
        raw += chunk;
      });
      res.on("end", () =>
        resolve(`GET ${path} -> ${res.statusCode} ${pyJson(JSON.parse(raw))}`),
      );
    }).on("error", reject);
  });
}

async function selfTest(): Promise<void> {
  const server = makeServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  console.log(
    "=== Chapter 35: liveness, readiness and draining (self-test on 127.0.0.1) ===",
  );
  console.log("-- 1. the process is up, the config is still loading");
  console.log(await get(port, "/healthz"));
  console.log(await get(port, "/readyz"));
  console.log("-- 2. the config loaded (release id from config_check)");
  state.releaseId = "aa71fbd80159";
  console.log(await get(port, "/readyz"));
  console.log("-- 3. the platform asks the process to stop: drain first");
  state.draining = true;
  console.log(await get(port, "/readyz"));
  console.log(await get(port, "/healthz"));
  console.log(
    "-- 4. after the grace period the server stops accepting and exits",
  );
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
  console.log("server stopped cleanly");
}

function serve(): void {
  const server = makeServer();
  state.releaseId = process.env.RELEASE_ID ?? "unknown";
  server.listen(Number(process.env.PORT ?? "8080"), "0.0.0.0");
  process.on("SIGTERM", () => {
    state.draining = true;
    // Give the load balancer time to see /readyz fail, then stop. Keep the drain shorter
    // than the platform's grace period (docker stop waits 10 s, Kubernetes 30 s, before
    // SIGKILL), so the requests still in flight can finish and the process exits cleanly.
    setTimeout(() => server.close(), 5_000);
  });
}

if (process.argv.includes("--serve")) serve();
else await selfTest();
