"""Chapter 35: the health endpoints and the graceful shutdown a deployed LLM service needs.

Two endpoints, with two different jobs:

- GET /healthz (liveness): "is this process able to make progress?" It
  checks nothing outside the process. If it checked the model provider, a
  provider outage would make every copy of the service fail its liveness
  probe at once, and the platform would restart all of them, which cures
  nothing and drops every request in flight.
- GET /readyz (readiness): "should this copy get new requests?" It is false
  until the configuration has loaded, and false again once the process
  has been told to stop, so the load balancer drains it before it exits.

Run it with no arguments to start a self-test: the server starts on a free
port on 127.0.0.1, the test calls it over HTTP, drains it and stops it.
That output is what the book shows. Run it with --serve to keep it running
(PORT, default 8080); it then drains on SIGTERM, as a container platform
sends before it stops a container. The TypeScript twin, health_server.ts,
prints the same self-test.
"""

from __future__ import annotations

import http.client
import json
import os
import signal
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class State:
    def __init__(self) -> None:
        self.release_id: str | None = None  # set once the config has loaded
        self.draining = False


STATE = State()


class DrainingServer(ThreadingHTTPServer):
    # The default is daemon threads, which are cut off when the process exits. With this,
    # server_close() waits for the requests still in flight.
    daemon_threads = False


class Handler(BaseHTTPRequestHandler):
    timeout = 4  # seconds: a connection that sends nothing must not hold up the exit

    def _send(self, status: int, body: dict[str, object]) -> None:
        data = json.dumps(body, sort_keys=True).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # the stdlib's name
        if self.path == "/healthz":
            self._send(200, {"status": "ok"})
        elif self.path == "/readyz":
            if STATE.release_id is None:
                self._send(503, {"status": "not ready", "reason": "config not loaded"})
            elif STATE.draining:
                self._send(503, {"status": "not ready", "reason": "draining"})
            else:
                self._send(200, {"release": STATE.release_id, "status": "ready"})
        else:
            self._send(404, {"status": "not found"})

    def log_message(self, format: str, *args: object) -> None:  # keep the output quiet
        return


def get(port: int, path: str) -> str:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.request("GET", path)
    response = conn.getresponse()
    body = json.loads(response.read())
    conn.close()
    return f"GET {path} -> {response.status} {json.dumps(body, sort_keys=True)}"


def self_test() -> None:
    server = DrainingServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    print("=== Chapter 35: liveness, readiness and draining (self-test on 127.0.0.1) ===")
    print("-- 1. the process is up, the config is still loading")
    print(get(port, "/healthz"))
    print(get(port, "/readyz"))
    print("-- 2. the config loaded (release id from config_check)")
    STATE.release_id = "aa71fbd80159"
    print(get(port, "/readyz"))
    print("-- 3. the platform asks the process to stop: drain first")
    STATE.draining = True
    print(get(port, "/readyz"))
    print(get(port, "/healthz"))
    print("-- 4. after the grace period the server stops accepting and exits")
    server.shutdown()
    server.server_close()
    thread.join()
    print("server stopped cleanly")


def serve() -> None:
    port = int(os.environ.get("PORT", "8080"))
    server = DrainingServer(("0.0.0.0", port), Handler)
    STATE.release_id = os.environ.get("RELEASE_ID", "unknown")

    def on_sigterm(signum: int, frame: object) -> None:
        STATE.draining = True
        # Give the load balancer time to see /readyz fail, then stop. Keep the drain shorter
        # than the platform's grace period (docker stop waits 10 s, Kubernetes 30 s, before
        # SIGKILL), so the requests still in flight can finish and the process exits cleanly.
        threading.Timer(5.0, server.shutdown).start()

    signal.signal(signal.SIGTERM, on_sigterm)
    server.serve_forever()
    server.server_close()  # wait for the requests in flight, then exit


if __name__ == "__main__":
    serve() if "--serve" in sys.argv else self_test()
