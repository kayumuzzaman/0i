"""Chapter 24: an MCP client that starts kestrel_server.py as a child process
and talks to it over stdio, revision 2026-07-28.

    python examples/24/stdio_client.py

Everything below is a real process and real pipes; nothing is simulated.
The TypeScript track's stdio_client.ts starts kestrel_server.ts the same way.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path
from typing import Any

Json = dict[str, Any]


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


# region client
META = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": {"name": "kestrel-agent", "version": "1.0.0"},
    "io.modelcontextprotocol/clientCapabilities": {},
}


class StdioClient:
    def __init__(self, command: list[str]) -> None:
        self.next_id = 1
        self.child = subprocess.Popen(
            command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, encoding="utf-8",
        )

    def send_raw(self, line: str) -> Json:
        assert self.child.stdin and self.child.stdout
        self.child.stdin.write(line + "\n")
        self.child.stdin.flush()
        # One request in flight at a time, so the next line is its reply.
        return json.loads(self.child.stdout.readline())

    def request(self, method: str, params: Json | None = None, meta: Json = META) -> Json:
        message = {"jsonrpc": "2.0", "id": self.next_id, "method": method,
                   "params": {**(params or {}), "_meta": meta}}
        self.next_id += 1
        return self.send_raw(dumps(message))

    def close(self) -> tuple[int, list[str]]:
        """Shutdown as the stdio transport describes it: close stdin, wait for exit."""
        assert self.child.stdin and self.child.stderr
        self.child.stdin.close()
        code = self.child.wait(timeout=10)
        # stderr is the server's log, not an error channel.
        return code, self.child.stderr.read().splitlines()
# endregion client


def show(label: str, value: Any) -> None:
    print(f"{label} {dumps(value)}")


# region session
def main() -> None:
    server = Path(__file__).with_name("kestrel_server.py")
    client = StdioClient([sys.executable, str(server)])

    print("== 1. server/discover (optional, but a cheap first probe)")
    discover = client.request("server/discover")["result"]
    show("versions:", discover["supportedVersions"])
    show("capabilities:", discover["capabilities"])
    show("serverInfo:", discover["_meta"]["io.modelcontextprotocol/serverInfo"])

    print("\n== 2. tools/list")
    tools = client.request("tools/list")["result"]
    for tool in tools["tools"]:
        read_only = "true" if tool["annotations"]["readOnlyHint"] else "false"
        print(f"{tool['name']}: readOnly={read_only} required={dumps(tool['inputSchema'].get('required', []))}")
    show("cache:", {"ttlMs": tools["ttlMs"], "cacheScope": tools["cacheScope"]})

    print("\n== 3. tools/call get_incident")
    got = client.request("tools/call", {"name": "get_incident", "arguments": {"id": "KES-INCIDENT-004"}})["result"]
    show("isError:", got["isError"])
    show("structuredContent:", got["structuredContent"])

    print("\n== 4. tools/call with a wrong id: a tool execution error")
    bad = client.request("tools/call", {"name": "get_incident", "arguments": {"id": "KES-INCIDENT-999"}})["result"]
    show("isError:", bad["isError"])
    print(f"text: {bad['content'][0]['text']}")

    print("\n== 5. resources and prompts")
    read = client.request("resources/read", {"uri": "kestrel://incidents/KES-INCIDENT-001"})["result"]
    show("resources/read:", {"mimeType": read["contents"][0]["mimeType"], "cacheScope": read["cacheScope"]})
    prompt = client.request("prompts/get", {"name": "handoff_note",
                                            "arguments": {"incident_id": "KES-INCIDENT-008"}})["result"]
    first = prompt["messages"][0]
    print(f"prompts/get: {first['role']}: {first['content']['text'][:72]}...")

    print("\n== 6. protocol errors")
    show("unknown tool:", client.request("tools/call", {"name": "drop_tables", "arguments": {}})["error"])
    old = {**META, "io.modelcontextprotocol/protocolVersion": "2025-11-25"}
    show("old version:", client.request("tools/list", {}, old)["error"])
    show("initialize:", client.request("initialize", {"protocolVersion": "2025-11-25"})["error"])
    show("no _meta:", client.send_raw('{"jsonrpc":"2.0","id":99,"method":"tools/list"}')["error"])

    print("\n== 7. shutdown: close stdin, wait for the process")
    code, log = client.close()
    print(f"exit code: {code}")
    show("server stderr:", log)
# endregion session


if __name__ == "__main__":
    main()
