"""Chapter 23 Example: Computer Use and Browser Agents.

Demonstrates accessibility tree parsing, action planning, and human-in-the-loop approval.
"""

from __future__ import annotations

from typing import TypedDict


class A11yNode(TypedDict, total=False):
    role: str
    name: str
    value: str
    level: int
    disabled: bool


class MockBrowserAgent:
    def __init__(self) -> None:
        self.url = "https://app.example.com/checkout"
        self.nodes: list[A11yNode] = [
            {"role": "heading", "name": "Checkout Cart", "level": 1},
            {"role": "textbox", "name": "Billing Email", "value": ""},
            {"role": "button", "name": "Apply Discount", "disabled": False},
            {"role": "button", "name": "Submit Order", "disabled": False},
        ]

    def run(self) -> list[str]:
        logs: list[str] = []

        def log(msg: str) -> None:
            logs.append(msg)
            print(msg)

        log(f"[BrowserAgent] Target URL: {self.url}")
        log("[BrowserAgent] Parsed Accessibility Tree:")
        for node in self.nodes:
            role = node.get("role")
            name = node.get("name")
            if role == "heading":
                log(f'  - role: {role}, name: "{name}", level: {node.get("level")}')
            elif role == "textbox":
                log(f'  - role: {role}, name: "{name}", value: "{node.get("value", "")}"')
            else:
                log(f'  - role: {role}, name: "{name}", disabled: {str(node.get("disabled", False)).lower()}')

        # Action 1: fill
        for node in self.nodes:
            if node.get("name") == "Billing Email":
                node["value"] = "user@kestrel.internal"
                log('[BrowserAgent] Action 1: fill textbox "Billing Email" with "user@kestrel.internal" -> SUCCESS')
                break

        # Action 2: discount
        log('[BrowserAgent] Action 2: click button "Apply Discount" -> SUCCESS (applied promo "AIENG2026")')

        # Action 3: submit requires approval
        log('[BrowserAgent] Action 3: click button "Submit Order" -> REQUIRES_APPROVAL')
        if self._check_approval("Submit Order", "MEDIUM"):
            log('[ApprovalGate] Human decision: APPROVED (risk level: MEDIUM, action: "Submit Order")')
            log('[BrowserAgent] Executed approved action: "Submit Order" -> ORDER_CONFIRMED (id: ORD-9921)')

        return logs

    def _check_approval(self, _action: str, _risk: str) -> bool:
        return True


def main() -> None:
    agent = MockBrowserAgent()
    agent.run()


if __name__ == "__main__":
    main()
