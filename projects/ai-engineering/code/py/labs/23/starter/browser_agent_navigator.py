"""Lab 23 Starter: Browser Agent Navigator."""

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
        pass

    def navigate(self, _page: BrowserPage) -> None:
        # TODO: Store active page
        pass

    def get_current_page(self) -> BrowserPage | None:
        return None

    def find_node(self, _role: str, _name: str) -> DOMNode | None:
        # TODO: Search page nodes by role and name
        return None

    def collect_fields(self) -> dict[str, str]:
        # TODO: Extract all key-values from form nodes
        return {}

    def execute_action(self, plan: ActionPlan, is_approved: bool = False) -> ActionResult:
        # TODO: Guard sensitive actions with approval gate and execute
        return {"success": False, "message": "Unimplemented"}
