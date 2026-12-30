"""Lab 23 Solution: Browser Agent Navigator."""

from __future__ import annotations

from typing import NotRequired, TypedDict


class DOMNode(TypedDict):
    id: str
    role: str
    name: str
    value: NotRequired[str]
    isActionable: NotRequired[bool]


class BrowserPage(TypedDict):
    url: str
    title: str
    nodes: list[DOMNode]


class ActionPlan(TypedDict):
    action: str
    targetId: str
    payload: NotRequired[str]


class ActionResult(TypedDict):
    success: bool
    message: str
    requiresApproval: NotRequired[bool]


class BrowserAgentNavigator:
    def __init__(self) -> None:
        self.current_page: BrowserPage | None = None
        self.extracted_data: dict[str, str] = {}

    def navigate(self, page: BrowserPage) -> None:
        self.current_page = page

    def get_current_page(self) -> BrowserPage | None:
        return self.current_page

    def find_node(self, role: str, name: str) -> DOMNode | None:
        if not self.current_page:
            return None
        lower_name = name.lower()
        for node in self.current_page["nodes"]:
            if node["role"] == role and lower_name in node["name"].lower():
                return node
        return None

    def collect_fields(self) -> dict[str, str]:
        if not self.current_page:
            return {}
        result: dict[str, str] = {}
        for node in self.current_page["nodes"]:
            if "value" in node:
                result[node["name"]] = node["value"]
        self.extracted_data.update(result)
        return dict(self.extracted_data)

    def execute_action(self, plan: ActionPlan, is_approved: bool = False) -> ActionResult:
        if not self.current_page:
            return {"success": False, "message": "No active page loaded"}

        target: DOMNode | None = None
        for n in self.current_page["nodes"]:
            if n["id"] == plan["targetId"]:
                target = n
                break

        if not target:
            return {"success": False, "message": f'Node with id "{plan["targetId"]}" not found'}

        if plan["action"] != "read" and not target.get("isActionable", False):
            return {"success": False, "message": f'Node "{target["name"]}" is not actionable'}

        is_sensitive = plan["action"] == "submit" or (
            plan["action"] == "click" and "submit" in target["name"].lower()
        )

        if is_sensitive and not is_approved:
            return {
                "success": False,
                "message": f'Action "{plan["action"]}" on "{target["name"]}" requires human approval',
                "requiresApproval": True,
            }

        if plan["action"] == "fill" and "payload" in plan:
            target["value"] = plan["payload"]
            return {"success": True, "message": f'Filled "{target["name"]}" with "{plan["payload"]}"'}

        if plan["action"] == "submit" or (plan["action"] == "click" and is_approved):
            return {"success": True, "message": f'Executed authorized action on "{target["name"]}"'}

        return {"success": True, "message": f'Read/Interacted with "{target["name"]}"'}
